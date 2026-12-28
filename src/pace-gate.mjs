/**
 * One shared gate in front of a site that dislikes fast robots. Every run passes through the same SQLite file:
 *  - one run per profile at a time (a lease; a crashed run's lease expires);
 *  - at least policy.min_interval_minutes between two loads, at most policy.max_per_day in any rolling 24 h;
 *  - a captcha or sign-in wall puts the profile on hold until a person has handled it and clearHold is called.
 * The policy has no defaults on purpose: choose your own numbers, start slow.
 */
import {DatabaseSync} from 'node:sqlite';
const fail=(code,detail)=>{throw Object.assign(new Error(code),{code,...(detail?{detail}:{})});};
export const HOLD_CODES=new Set(['captcha','auth_required']);
const iso=ms=>new Date(ms).toISOString();

export function openPaceGate({path,policy={},clock=()=>new Date()}){
  const P={...policy};
  if(!(P.min_interval_minutes>0))fail('invalid_pace_policy');
  if(!(Number.isInteger(P.max_per_day)&&P.max_per_day>=1))fail('invalid_pace_policy');
  if(!(P.lease_minutes>=5&&P.lease_minutes<=120))fail('invalid_pace_policy');
  const db=new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=10000;
    CREATE TABLE IF NOT EXISTS pace_gate(
      key TEXT PRIMARY KEY,last_access_at TEXT,lease_owner TEXT,lease_until TEXT,
      hold_code TEXT,hold_at TEXT,hold_owner TEXT,starts_json TEXT NOT NULL DEFAULT '[]',
      last_cleared_at TEXT,last_cleared_reason TEXT,updated_at TEXT NOT NULL);`);
  if(!db.prepare("PRAGMA table_info('pace_gate')").all().some(c=>c.name==='prev_access_at'))db.exec('ALTER TABLE pace_gate ADD COLUMN prev_access_at TEXT');
  if(!db.prepare("PRAGMA table_info('pace_gate')").all().some(c=>c.name==='last_cleared_evidence'))db.exec('ALTER TABLE pace_gate ADD COLUMN last_cleared_evidence TEXT');
  const get=key=>db.prepare('SELECT * FROM pace_gate WHERE key=?').get(key)??null;
  const put=row=>db.prepare(`INSERT INTO pace_gate(key,last_access_at,lease_owner,lease_until,hold_code,hold_at,hold_owner,starts_json,last_cleared_at,last_cleared_reason,updated_at,prev_access_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET last_access_at=excluded.last_access_at,prev_access_at=excluded.prev_access_at,lease_owner=excluded.lease_owner,
    lease_until=excluded.lease_until,hold_code=excluded.hold_code,hold_at=excluded.hold_at,hold_owner=excluded.hold_owner,
    starts_json=excluded.starts_json,last_cleared_at=excluded.last_cleared_at,last_cleared_reason=excluded.last_cleared_reason,updated_at=excluded.updated_at`)
    .run(row.key,row.last_access_at??null,row.lease_owner??null,row.lease_until??null,row.hold_code??null,row.hold_at??null,row.hold_owner??null,
      JSON.stringify(row.starts??[]),row.last_cleared_at??null,row.last_cleared_reason??null,row.updated_at,row.prev_access_at??null);
  function tx(fn){db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out;}catch(e){try{db.exec('ROLLBACK');}catch{}throw e;}}
  const load=(key,t)=>{const r=get(key);const starts=r?JSON.parse(r.starts_json).filter(s=>t-Date.parse(s)<86400000):[];
    return r?{...r,starts}:{key,starts:[]};};
  /** What the gate would answer now, without taking anything. */
  function view(key,t=clock().getTime()){
    const r=load(key,t),interval=P.min_interval_minutes*60000;
    const leaseLive=r.lease_owner&&r.lease_until&&Date.parse(r.lease_until)>t;
    const cooldownAt=r.last_access_at?Date.parse(r.last_access_at)+interval:t;
    const capAt=r.starts.length>=P.max_per_day?Date.parse([...r.starts].sort()[r.starts.length-P.max_per_day])+86400000:t;
    let blocked=null,next=Math.max(t,cooldownAt,capAt,leaseLive?Date.parse(r.lease_until):t);
    if(r.hold_code)blocked='pace_hold_manual';
    else if(leaseLive)blocked='pace_busy';
    else if(capAt>t)blocked='pace_daily_cap_reached';
    else if(cooldownAt>t)blocked='pace_cooldown';
    return {key,blocked,next_allowed_at:r.hold_code?null:iso(next),hold:r.hold_code?{code:r.hold_code,since:r.hold_at,owner:r.hold_owner}:null,
      lease:leaseLive?{owner:r.lease_owner,until:r.lease_until}:null,stale_lease:Boolean(r.lease_owner&&!leaseLive),
      last_access_at:r.last_access_at??null,last_cleared_at:r.last_cleared_at??null,last_cleared_evidence:r.last_cleared_evidence??null,loads_last_24h:r.starts.length,policy:{...P}};
  }
  /** Take the profile for one run. Throws pace_* with next_allowed_at; nothing is waited for. */
  function acquire({key,owner}){
    if(!key||!owner)fail('invalid_pace_request');
    return tx(()=>{
      const t=clock().getTime(),v=view(key,t);
      if(v.blocked==='pace_hold_manual')fail('pace_hold_manual',{reason:v.hold.code,since:v.hold.since});
      if(v.blocked)fail(v.blocked,{next_allowed_at:v.next_allowed_at,...(v.blocked==='pace_daily_cap_reached'?{max_per_day:P.max_per_day}:{})});
      const r=load(key,t);
      // The page load follows immediately: the cooldown is counted from here, not from the end of the run.
      put({...r,prev_access_at:r.last_access_at??null,last_access_at:iso(t),lease_owner:owner,lease_until:iso(t+P.lease_minutes*60000),starts:[...r.starts,iso(t)],updated_at:iso(t)});
      return {key,owner,granted_at:iso(t),lease_until:iso(t+P.lease_minutes*60000)};
    });
  }
  /** End of a run (success or failure). A captcha / sign-in wall puts the profile on hold for a human.
   *  touched:false = the run failed before the page was requested: that load is not counted. */
  function release({key,owner,code=null,touched=true}){
    return tx(()=>{
      const t=clock().getTime(),r0=load(key,t);
      const mine=r0.lease_owner===owner;
      const r=mine&&!touched?{...r0,last_access_at:r0.prev_access_at??null,starts:r0.starts.slice(0,-1)}:r0;
      const hold=HOLD_CODES.has(code)?{hold_code:code,hold_at:iso(t),hold_owner:owner}:{};
      put({...r,...(mine?{lease_owner:null,lease_until:null}:{}),...hold,updated_at:iso(t)});
      return view(key,t);
    });
  }
  /** Only after a person has solved the captcha / signed in again in the profile. */
  function clearHold({key,reason,evidence_ref=null}){
    if(typeof reason!=='string'||reason.trim().length<8)fail('invalid_pace_request');
    return tx(()=>{
      const t=clock().getTime(),r=load(key,t);if(!r.hold_code)fail('pace_hold_not_set');
      put({...r,hold_code:null,hold_at:null,hold_owner:null,last_cleared_at:iso(t),last_cleared_reason:reason.trim().slice(0,200),updated_at:iso(t)});
      db.prepare('UPDATE pace_gate SET last_cleared_evidence=? WHERE key=?').run(evidence_ref,key);
      return view(key,t);
    });
  }
  return Object.freeze({acquire,release,clearHold,view,policy:{...P},close:()=>db.close()});
}
