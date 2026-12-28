// Egress gate: before ANY site is touched in a browser profile, the profile itself must show an exit IP that is
// (1) not this computer's own IP, (2) not in this computer's own country, (3) in the expected country when one is set.
// Otherwise fail with proxy_leak. No automatic retry; a person looks first. Never reads or prints proxy credentials.
const fail=(code,detail)=>{throw Object.assign(new Error(code),{code,...(detail?{detail}:{})});};
export const IP_ECHO=['https://ipinfo.io/json','https://ipapi.co/json/'];
const COUNTRY=/^[A-Z]{2}$/;

export function parseEcho(text){
  let j;try{j=JSON.parse(String(text).trim());}catch{return null;}
  const ip=String(j?.ip??'').trim();const country=String(j?.country??j?.country_code??'').trim().toUpperCase();
  return /^[0-9a-f:.]{3,45}$/i.test(ip)?{ip,country:COUNTRY.test(country)?country:null}:null;
}

/** Pure decision: host = this computer's direct {ip,country}; exit = what the profile shows. */
export function judgeEgress({host,exit,expectedCountry=null}){
  if(!exit?.ip)return {ok:false,reason:'exit_ip_unreadable'};
  if(host?.ip&&exit.ip===host.ip)return {ok:false,reason:'exit_ip_is_host_ip'};
  if(host?.country&&exit.country&&exit.country===host.country)return {ok:false,reason:'exit_country_is_host_country'};
  if(expectedCountry&&exit.country!==String(expectedCountry).toUpperCase())return {ok:false,reason:'exit_country_unexpected'};
  if(!exit.country)return {ok:false,reason:'exit_country_unreadable'};
  return {ok:true};
}

let hostCache=null;
export async function hostEgress({fetchImpl=fetch,now=Date.now(),ttlMs=10*60e3}={}){
  if(hostCache&&now-hostCache.at<ttlMs)return hostCache.value;
  for(const url of IP_ECHO){
    try{const r=await fetchImpl(url,{signal:AbortSignal.timeout(8000)});const v=parseEcho(await r.text());
      if(v){hostCache={at:now,value:v};return v;}}catch{}
  }
  fail('proxy_leak',{observed_state:'HOST_IP_UNKNOWN',reason:'host_ip_unreadable'});
}

/** Reads the exit IP inside the browser behind wsUrl through a throwaway tab (raw CDP; no Playwright context). */
export async function profileEgress(wsUrl,{timeoutMs=25000}={}){
  const ws=new WebSocket(wsUrl);let id=0;const waiting=new Map();
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const n=++id;waiting.set(n,{resolve,reject});
    ws.send(JSON.stringify({id:n,method,params,...(sessionId?{sessionId}:{})}));});
  ws.onmessage=e=>{let m;try{m=JSON.parse(e.data);}catch{return;}const w=waiting.get(m.id);if(!w)return;waiting.delete(m.id);
    m.error?w.reject(new Error(m.error.message)):w.resolve(m.result);};
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=()=>reject(new Error('cdp_ws_error'));setTimeout(()=>reject(new Error('cdp_ws_timeout')),8000);});
  let targetId=null;
  try{
    for(const url of IP_ECHO){
      ({targetId}=await send('Target.createTarget',{url,background:true}));
      const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
      const until=Date.now()+timeoutMs/IP_ECHO.length;let v=null;
      while(Date.now()<until&&!v){await new Promise(r=>setTimeout(r,1200));
        const r=await send('Runtime.evaluate',{expression:'document.body?document.body.innerText:""',returnByValue:true},sessionId).catch(()=>null);
        v=parseEcho(r?.result?.value??'');}
      await send('Target.closeTarget',{targetId}).catch(()=>{});targetId=null;
      if(v)return v;
    }
    return null;
  }finally{if(targetId)await send('Target.closeTarget',{targetId}).catch(()=>{});try{ws.close();}catch{}}
}

/** Full gate. Throws proxy_leak (with reason, exit country, never the IP) unless the exit is clean. */
export async function assertEgress(wsUrl,{expectedCountry=null,fetchImpl=fetch,readExit=profileEgress}={}){
  const host=await hostEgress({fetchImpl});
  const exit=await readExit(wsUrl).catch(()=>null);
  const verdict=judgeEgress({host,exit,expectedCountry});
  if(!verdict.ok)fail('proxy_leak',{observed_state:'EGRESS_'+verdict.reason.toUpperCase(),reason:verdict.reason,exit_country:exit?.country??null,expected_country:expectedCountry});
  return {exit_country:exit.country};
}
