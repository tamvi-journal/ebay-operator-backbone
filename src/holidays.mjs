/**
 * US holidays with real dates, computed by rule. An item must ARRIVE before its day: last day to list = the day minus the
 * delivery time minus 3 days for ordering. Hunting for a holiday opens scan_from days before it.
 */
const DAY=86400000;
export const SHIP_DAYS_TYPICAL=14,SHIP_DAYS_SLOW=16,ORDER_DAYS=3;
// Order matters for holidayOf(): the narrower match first (Advent before Christmas, New Year before Christmas).
const ymd=(y,m,d)=>`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
const fixed=(m,d)=>y=>ymd(y,m,d);
/** nth weekday (0=Sun) of a month; n=-1 = last. */
const nth=(m,wd,n)=>y=>{if(n<0){const last=new Date(Date.UTC(y,m,0));const back=(last.getUTCDay()-wd+7)%7;return ymd(y,m,last.getUTCDate()-back);}
  const first=new Date(Date.UTC(y,m-1,1)).getUTCDay();return ymd(y,m,1+((wd-first+7)%7)+7*(n-1));};
/** Western Easter (anonymous Gregorian computus). */
export function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),
  h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1;return ymd(y,mo,da);}
export const HOLIDAYS=Object.freeze([
  {key:'advent',name:'Advent calendars (start 1 Dec)',seed:null,words:/\badvent\b/i,scan_from:75,date:fixed(12,1)},
  {key:'new-year',name:"New Year's Eve",seed:'new years eve',category:'166725',words:/\bnew years?\b|\bnye\b/i,scan_from:50,date:fixed(12,31)},
  {key:'christmas',name:'Christmas',seed:'christmas',category:'166725',words:/christmas|x-?mas|\bsanta\b|\bnoel\b|stocking stuffer/i,scan_from:75,date:fixed(12,25)},
  {key:'valentine',name:"Valentine's Day",seed:'valentine',category:'166725',words:/valentine/i,scan_from:75,date:fixed(2,14)},
  {key:'st-patricks',name:"St. Patrick's Day",seed:'st patricks',category:'166725',words:/st\.? ?patrick|shamrock|leprechaun/i,scan_from:60,date:fixed(3,17)},
  {key:'easter',name:'Easter',seed:'easter',category:'166725',words:/\beaster\b/i,scan_from:70,date:easter},
  {key:'mothers-day',name:"Mother's Day",seed:'mom',category:'155101',words:/mother'?s day|\bmom gift/i,scan_from:65,date:nth(5,0,2)},
  {key:'fathers-day',name:"Father's Day",seed:'dad',category:'10033',words:/father'?s day|\bdad gift/i,scan_from:60,date:nth(6,0,3)},
  {key:'july-4',name:'4th of July',seed:'4th of july',category:'166725',words:/4th of july|fourth of july|independence day/i,scan_from:60,date:fixed(7,4)},
  {key:'halloween',name:'Halloween',seed:'halloween',category:'166725',words:/halloween/i,scan_from:75,date:fixed(10,31)},
  {key:'thanksgiving',name:'Thanksgiving',seed:'thanksgiving',category:'166725',words:/thanksgiving/i,scan_from:60,date:nth(11,4,4)},
]);
const at=d=>Date.parse(d+'T00:00:00-05:00'); // US Eastern midnight
/** The holiday a title/keyword is for (null when it is everyday goods). */
export function holidayOf(text){const t=String(text??'');return HOLIDAYS.find(h=>h.words.test(t))??null;}
/** Next occurrence (the day itself still counts). */
export function nextDate(h,now){const y=new Date(now).getUTCFullYear();return [y-1,y,y+1].map(x=>at(h.date(x))).find(t=>t+DAY>now)??null;}
export function lastListDay(h,now,shipMax=SHIP_DAYS_SLOW){const t=nextDate(h,now);return t==null?null:t-(shipMax+ORDER_DAYS)*DAY;}
/** Too late to promise arrival for this text's holiday (shipMax = the item's slowest delivery). */
export function tooLateFor(text,now,shipMax=SHIP_DAYS_SLOW){const h=holidayOf(text);if(!h)return null;const l=lastListDay(h,now,shipMax);
  return l!=null&&now>l?{key:h.key,name:h.name,date:new Date(nextDate(h,now)).toISOString().slice(0,10)}:null;}
/** Holidays whose scan window is open now (worth a scan), nearest first. */
export function holidaysOpen(now){
  return HOLIDAYS.filter(h=>h.seed).flatMap(h=>{const t=nextDate(h,now);if(t==null)return [];
    const open=now>=t-h.scan_from*DAY&&now<=t-(SHIP_DAYS_TYPICAL+ORDER_DAYS)*DAY;
    return open?[{seed:h.seed,category:h.category,key:h.key,name:h.name,days_to_peak:Math.round((t-now)/DAY),
      last_list_day:new Date(lastListDay(h,now,SHIP_DAYS_TYPICAL)).toISOString().slice(0,10)}]:[];})
    .sort((a,b)=>a.days_to_peak-b.days_to_peak);
}
/** One line for the agent: what is open now, what closes when, what opens next. */
export function holidayNote(now){
  const rows=HOLIDAYS.filter(h=>h.key!=='advent').map(h=>{const t=nextDate(h,now);return t==null?null:{h,t,open:t-h.scan_from*DAY,last:lastListDay(h,now,SHIP_DAYS_TYPICAL)};}).filter(Boolean).sort((a,b)=>a.t-b.t);
  const d=x=>new Date(x).toISOString().slice(5,10);
  const open=rows.filter(r=>now>=r.open&&now<=r.last).map(r=>`${r.h.name} (list until ${d(r.last)})`);
  const late=rows.filter(r=>now>r.last&&now<r.t+DAY).map(r=>`${r.h.name} (past ${d(r.last)}: only 'may arrive after' listings)`);
  const next=rows.filter(r=>now<r.open).slice(0,2).map(r=>`${r.h.name} (scan from ${d(r.open)})`);
  return `Holidays — open: ${open.join(', ')||'none'}; closing: ${late.join(', ')||'none'}; next: ${next.join(', ')||'none'}. Everyday goods run all year by traffic.`;
}
/** A holiday item that should not be sourced now: past its last listing day, or not yet in its scan window (Dec 27 → next Christmas is 363 days away). */
export function outOfSeason(text,now,shipMax=SHIP_DAYS_TYPICAL){const h=holidayOf(text);if(!h)return false;const t=nextDate(h,now);if(t==null)return true;
  return now>t-(shipMax+ORDER_DAYS)*DAY||now<t-h.scan_from*DAY;}
