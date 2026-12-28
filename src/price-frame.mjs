import {RULES} from './rules.mjs';
const need=(name,v)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0)throw Object.assign(new Error('missing_'+name),{code:'missing_'+name});return v;};
const cents=v=>Math.round((v+Number.EPSILON)*100)/100;
const up=v=>Math.ceil(v*100-1e-9)/100;
const costOf=i=>need('item_cost',i.item_cost)+need('source_shipping',i.source_shipping);

/** What is left after one sale. An unknown cost is never zero: a missing number throws instead of looking like profit. */
export function profitOf(input,rules=RULES){
  const total=need('price',input.price)+need('buyer_shipping',input.buyer_shipping);
  return cents(total-total*(rules.fee_rate+rules.ad_rate)-rules.fixed_fee-rules.reserve-costOf(input));
}
/** The lowest item price that still leaves min_profit. */
export function lowestPrice(input,rules=RULES){
  return up((costOf(input)+rules.fixed_fee+rules.reserve+rules.min_profit)/(1-rules.fee_rate-rules.ad_rate)-need('buyer_shipping',input.buyer_shipping));
}
/** What buyers already pay for the same product: the median, weighted by how many each listing sold. */
export function crowdTotal(comparables){
  const rows=comparables.filter(c=>c.sold>0&&c.buyer_total>0).sort((a,b)=>a.buyer_total-b.buyer_total);
  const half=rows.reduce((n,c)=>n+c.sold,0)/2;let n=0;
  for(const c of rows){n+=c.sold;if(n>=half)return c.buyer_total;}
  return null;
}
/** Sell at the crowd's price. If that leaves too little profit, drop the item; do not list above the crowd. */
export function priceFor({comparables,...input},rules=RULES){
  const crowd=crowdTotal(comparables);
  if(crowd===null)return {ok:false,why:'nobody sells the same product yet'};
  const price=cents(crowd-need('buyer_shipping',input.buyer_shipping)),lowest=lowestPrice(input,rules);
  if(price<=0||price<lowest)return {ok:false,why:'crowd price '+price+' is under our lowest '+lowest};
  return {ok:true,price,profit:profitOf({...input,price},rules)};
}
