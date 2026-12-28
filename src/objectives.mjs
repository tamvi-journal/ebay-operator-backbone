/**
 * Shared daily objective: "N products that meet the bar". Work is split into steps (kind + subject). A step is CLAIMED
 * with a lease before it runs, so two agents never do the same step; a DONE step is not repeated that day; a FAILED step
 * waits until next_eligible_at. A product counts only when verifyCandidate (your own check) confirms it, and only once.
 */
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
const fail=(code,detail)=>{throw Object.assign(new Error(code),{code,...(detail?{detail}:{})});};
const iso=ms=>new Date(ms).toISOString();
export const STEP_KINDS=Object.freeze(['niche_screen','full_research','match','draft','publish','review']);
export const DEFAULT_OBJECTIVE_POLICY=Object.freeze({lease_minutes:30,tz_offset_minutes:420});
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const subjectKey=s=>String(s).trim().toLowerCase().replace(/\s+/g,' ');

export function openObjectives({path,policy={},clock=()=>new Date(),verifyCandidate}){
  const P={...DEFAULT_OBJECTIVE_POLICY,...policy};
  if(!(Number.isInteger(P.target)&&P.target>=1))fail('invalid_objective_policy');
  if(!(P.lease_minutes>=5&&P.lease_minutes<=180))fail('invalid_objective_policy');
  if(typeof verifyCandidate!=='function')fail('invalid_objective_policy');
  const db=new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=10000;
    CREATE TABLE IF NOT EXISTS objectives(objective_id TEXT PRIMARY KEY,store_alias TEXT NOT NULL,day TEXT NOT NULL,target INTEGER NOT NULL,
      status TEXT NOT NULL,created_at TEXT NOT NULL,completed_at TEXT,receipt_json TEXT);
    CREATE TABLE IF NOT EXISTS objective_steps(step_id TEXT PRIMARY KEY,objective_id TEXT NOT NULL,kind TEXT NOT NULL,subject TEXT NOT NULL,
      owner TEXT NOT NULL,state TEXT NOT NULL,lease_until TEXT,blocker TEXT,next_eligible_at TEXT,note TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS objective_steps_by_subject ON objective_steps(objective_id,kind,subject);
    CREATE TABLE IF NOT EXISTS objective_verified(store_alias TEXT NOT NULL,identity_key TEXT NOT NULL,objective_id TEXT NOT NULL,step_id TEXT NOT NULL,
      run_id TEXT NOT NULL,candidate_id TEXT NOT NULL,title TEXT,contribution TEXT,recorded_by TEXT NOT NULL,at TEXT NOT NULL,PRIMARY KEY(store_alias,identity_key));
    CREATE TABLE IF NOT EXISTS objective_operations(operation_id TEXT PRIMARY KEY,request_digest TEXT NOT NULL,result_json TEXT NOT NULL);`);
  function tx(fn){db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out;}catch(e){try{db.exec('ROLLBACK');}catch{}throw e;}}
  const dayOf=t=>iso(t+P.tz_offset_minutes*60000).slice(0,10);
  const idOf=(store,day)=>`objective:${store}:${day}`;
  function once(operation_id,request,fn){
    const d=digest(request),row=db.prepare('SELECT * FROM objective_operations WHERE operation_id=?').get(operation_id);
    if(row){if(row.request_digest!==d)fail('operation_conflict');return JSON.parse(row.result_json);}
    const out=fn();db.prepare('INSERT INTO objective_operations VALUES(?,?,?)').run(operation_id,d,JSON.stringify(out));return out;
  }
  function ensure(store_alias,day,t){
    const id=idOf(store_alias,day);
    let row=db.prepare('SELECT * FROM objectives WHERE objective_id=?').get(id);
    if(!row){db.prepare('INSERT INTO objectives VALUES(?,?,?,?,?,?,?,?)').run(id,store_alias,day,P.target,'OPEN',iso(t),null,null);
      row=db.prepare('SELECT * FROM objectives WHERE objective_id=?').get(id);}
    return row;
  }
  function view(objective_id,t){
    const o=db.prepare('SELECT * FROM objectives WHERE objective_id=?').get(objective_id);if(!o)fail('objective_not_found');
    const verified=db.prepare('SELECT identity_key,run_id,candidate_id,title,contribution,recorded_by,at FROM objective_verified WHERE objective_id=? ORDER BY at').all(objective_id).map(r=>({...r}));
    const steps=db.prepare('SELECT * FROM objective_steps WHERE objective_id=? ORDER BY created_at DESC, rowid DESC').all(objective_id).map(r=>({...r}));
    const live=s=>s.state==='CLAIMED'&&Date.parse(s.lease_until)>t;
    const shape=s=>({step_id:s.step_id,kind:s.kind,subject:s.subject,owner:s.owner,state:s.state==='CLAIMED'&&!live(s)?'EXPIRED':s.state,
      lease_until:s.lease_until,blocker:s.blocker,next_eligible_at:s.next_eligible_at,note:s.note,updated_at:s.updated_at});
    return {objective_id,store_alias:o.store_alias,day:o.day,target:o.target,status:o.status,verified_count:verified.length,
      remaining:Math.max(0,o.target-verified.length),verified,active_claims:steps.filter(live).map(shape),
      waiting:steps.filter(s=>s.state==='FAILED'&&s.next_eligible_at&&Date.parse(s.next_eligible_at)>t).map(shape),
      recent_steps:steps.slice(0,20).map(shape),receipt:o.receipt_json?JSON.parse(o.receipt_json):null};
  }
  /** Read (and open, if missing) today's objective for a store. */
  function get({store_alias,day}){
    if(!store_alias)fail('invalid_objective_request');
    return tx(()=>{const t=clock().getTime(),d=day??dayOf(t);if(!/^\d{4}-\d{2}-\d{2}$/.test(d))fail('invalid_objective_request');
      return view(ensure(store_alias,d,t).objective_id,t);});
  }
  /** Take one step of today's objective before doing it. */
  function claim({operation_id,store_alias,owner,kind,subject}){
    if(!operation_id||!store_alias||!owner||!STEP_KINDS.includes(kind)||!subject||!String(subject).trim())fail('invalid_objective_request');
    const subj=subjectKey(subject);
    return tx(()=>once(operation_id,{a:'claim',store_alias,owner,kind,subj},()=>{
      const t=clock().getTime(),o=ensure(store_alias,dayOf(t),t);
      const same=db.prepare('SELECT * FROM objective_steps WHERE objective_id=? AND kind=? AND subject=? ORDER BY created_at DESC, rowid DESC').all(o.objective_id,kind,subj);
      const live=same.find(s=>s.state==='CLAIMED'&&Date.parse(s.lease_until)>t);
      if(live)fail('objective_step_claimed',{owner:live.owner,lease_until:live.lease_until,step_id:live.step_id});
      const done=same.find(s=>s.state==='DONE');if(done)fail('objective_step_done',{step_id:done.step_id,owner:done.owner});
      const wait=same.find(s=>s.state==='FAILED'&&s.next_eligible_at&&Date.parse(s.next_eligible_at)>t);
      if(wait)fail('objective_step_not_eligible',{next_eligible_at:wait.next_eligible_at,reason:wait.blocker});
      const step_id=`step-${digest([o.objective_id,kind,subj,operation_id]).slice(0,16)}`,lease=iso(t+P.lease_minutes*60000);
      db.prepare('INSERT INTO objective_steps VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(step_id,o.objective_id,kind,subj,owner,'CLAIMED',lease,null,null,null,iso(t),iso(t));
      return {step_id,objective_id:o.objective_id,kind,subject:subj,owner,lease_until:lease,remaining:view(o.objective_id,t).remaining};
    }));
  }
  /** Close a claimed step: done (optionally with products that met the bar), failed (blocker + when it may be tried again), or released. */
  function record({operation_id,step_id,owner,outcome,note=null,blocker=null,next_eligible_at=null,verified=[]}){
    if(!operation_id||!step_id||!owner||!['done','failed','released'].includes(outcome))fail('invalid_objective_request');
    if(outcome!=='done'&&verified.length)fail('invalid_objective_request');
    if(outcome==='failed'&&!blocker)fail('invalid_objective_request');
    return tx(()=>once(operation_id,{a:'record',step_id,owner,outcome,note,blocker,next_eligible_at,verified},()=>{
      const t=clock().getTime(),s=db.prepare('SELECT * FROM objective_steps WHERE step_id=?').get(step_id);
      if(!s)fail('objective_step_not_found');
      if(s.owner!==owner||s.state!=='CLAIMED')fail('objective_step_not_claimed',{owner:s.owner,state:s.state});
      const accepted=[],duplicates=[],store=db.prepare('SELECT store_alias FROM objectives WHERE objective_id=?').get(s.objective_id).store_alias;
      for(const v of verified){
        const c=verifyCandidate({...v,store_alias:store});// throws objective_candidate_not_verified
        const prev=db.prepare('SELECT objective_id,run_id FROM objective_verified WHERE store_alias=? AND identity_key=?').get(store,c.identity_key);
        if(prev){duplicates.push({identity_key:c.identity_key,first_counted_in:prev.objective_id,run_id:prev.run_id});continue;}
        db.prepare('INSERT INTO objective_verified VALUES(?,?,?,?,?,?,?,?,?,?)').run(store,c.identity_key,s.objective_id,step_id,v.run_id,v.candidate_id,
          c.title??null,c.contribution==null?null:String(c.contribution),owner,iso(t));
        accepted.push(c.identity_key);
      }
      const state={done:'DONE',failed:'FAILED',released:'RELEASED'}[outcome];
      db.prepare('UPDATE objective_steps SET state=?,lease_until=NULL,blocker=?,next_eligible_at=?,note=?,updated_at=? WHERE step_id=?')
        .run(state,blocker,next_eligible_at,note?String(note).slice(0,300):null,iso(t),step_id);
      let v=view(s.objective_id,t);
      if(v.status==='OPEN'&&v.verified_count>=v.target){
        const receipt={completed_at:iso(t),target:v.target,verified:v.verified.map(x=>({identity_key:x.identity_key,run_id:x.run_id,candidate_id:x.candidate_id,recorded_by:x.recorded_by})),
          steps:db.prepare('SELECT COUNT(*) n FROM objective_steps WHERE objective_id=?').get(s.objective_id).n};
        receipt.digest=digest(receipt);
        db.prepare('UPDATE objectives SET status=?,completed_at=?,receipt_json=? WHERE objective_id=?').run('COMPLETE',iso(t),JSON.stringify(receipt),s.objective_id);
        v=view(s.objective_id,t);
      }
      return {step_id,state,accepted,duplicates,objective:{objective_id:v.objective_id,status:v.status,verified_count:v.verified_count,remaining:v.remaining,receipt:v.receipt}};
    }));
  }
  return Object.freeze({get,claim,record,policy:{...P},close:()=>db.close()});
}
