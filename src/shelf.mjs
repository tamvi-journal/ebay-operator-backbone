import {RULES} from './rules.mjs';
/** The next charm price (.99 or .49) at least `cut` lower: 18.99 -> 17.99. */
export function lower(price,cut=RULES.reprice_cut){
  const t=price*(1-cut),n=Math.floor(t);
  const c=[n-0.01,n+0.49,n+0.99].filter(x=>x<=t+1e-9&&x>0).sort((a,b)=>b-a)[0];
  return Math.round((c??t)*100)/100;
}
/** One live listing -> keep, reprice or end. Views are for the last 30 days; profit is what one sale leaves now. */
export function judge({days,views,watchers=0,price,profit,days_since_reprice=null},rules=RULES){
  if(days<rules.warm_days)return {action:'keep',why:'still new'};
  if(days>=rules.no_view_days&&views===0&&watchers===0)return {action:'end',why:'nobody has seen it'};
  if(days>=rules.no_watcher_days&&watchers===0)return {action:'end',why:'a month and nobody is watching'};
  if(watchers===1&&views>=10)return {action:'keep',why:'someone is watching'};
  if(days_since_reprice!==null&&days_since_reprice<rules.reprice_every_days)return {action:'keep',why:'give the last price time'};
  const next=lower(price,rules.reprice_cut);
  if(profit-(price-next)<rules.min_profit)return days>=rules.stuck_days&&watchers===0
    ?{action:'end',why:'cannot go cheaper and nobody is watching'}:{action:'keep',why:'already at the lowest price'};
  return {action:'reprice',price:next,why:watchers>=2?'watchers get told about a price drop':views<10?'too few views':'seen but not wanted'};
}
