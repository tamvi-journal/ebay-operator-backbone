import {assertMove} from './state-machine.mjs';
import {whyNot} from './choose.mjs';
import {refuse,confirmed} from './match.mjs';
import {priceFor} from './price-frame.mjs';

/** One product through the whole line, up to a published listing. Stops at the first step that says no. */
export async function runOne({product,adapters,buyer_shipping,rules,now}){
  let state='found';const log=[];
  const go=(to,why)=>{state=assertMove(state,to);log.push({state,why});};
  const end=()=>({state,log});
  const no=whyNot(product,{rules,now});
  if(no.length){go('rejected',no.join(', '));return end();}
  const comparables=product.comparables??[product],offers=await adapters.findSources(product),refused=[];
  const good=offers.filter(offer=>{const why=refuse({keyword:product.keyword??product.title,market_prices:comparables.map(c=>c.price),offer,ebay_title:product.title});
    if(why.length)refused.push(why.join(', '));return !why.length;}).sort((a,b)=>a.item_cost+a.source_shipping-b.item_cost-b.source_shipping);
  if(!good.length){go('rejected',refused.join(' | ')||'no source');return end();}
  go('sourced',good.length+' of '+offers.length+' offers');
  let offer=null;for(const o of good)if(confirmed(await adapters.lookAtPhotos(product,o))){offer=o;break;}
  if(!offer){go('rejected','the photos show another product');return end();}
  go('matched',offer.id);
  const p=priceFor({comparables,buyer_shipping,item_cost:offer.item_cost,source_shipping:offer.source_shipping},rules);
  if(!p.ok){go('rejected',p.why);return end();}
  go('priced','sell at '+p.price+', keep '+p.profit);
  await adapters.saveDraft(product,offer,p.price);go('drafted','saved');
  go('publishing','sent once');
  const {outcome,item_id}=await adapters.publish(product,offer,p.price);
  if(outcome==='live')go('live',item_id);
  else if(outcome==='refused')go('drafted','eBay refused it: read the reason, fix, then publish again');
  else go('ambiguous','unknown result: look on eBay by hand, do not send again');
  return end();
}
