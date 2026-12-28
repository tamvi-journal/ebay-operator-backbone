import {RULES} from './rules.mjs';
import {outOfSeason} from './holidays.mjs';
const UNBRANDED=/^(unbranded|non[- ]?branded|generic|no[- ]?brand|n\/a|none|unknown|does not apply|hand ?made|handcrafted|fashion( jewelry)?|costume jewelry)$/i;
const LINGERIE=/lingerie|stocking|bralette|babydoll|bodysuit|pajama|garter/i;
const PRECIOUS=/\b(925|sterling|solid\s+(gold|silver)|real\s+(gold|silver)|(10|14|18|24)k\s+solid)\b/i;
const CUSTOM=/\b(personali[sz]ed|custom(ized)?|engraved name|your (photo|name|text))\b/i;
const FAMOUS=/\b(disney|marvel|star wars|harry potter|hello kitty|pok[eé]mon|nintendo|barbie|lego|nfl|nba|mlb|nike|adidas|gucci|chanel|louis vuitton|tiffany|pandora|swarovski|stanley|yeti)\b/i;

/** Why an eBay listing is not worth copying. Empty list = worth sourcing. moreBrands: names you met yourself. */
export function whyNot(l,{now=Date.now(),rules=RULES,moreBrands=[]}={}){
  const t=String(l.title??''),low=t.toLowerCase(),why=[];
  const min=LINGERIE.test(t)?rules.price_min_lingerie:rules.price_min;
  if(!(l.sold>=rules.min_sold))why.push('sold too few');
  if(!(l.price>=min&&l.price<=rules.price_max))why.push('price out of band');
  if((l.brand&&!UNBRANDED.test(l.brand.trim()))||FAMOUS.test(t)||moreBrands.some(b=>low.includes(b.toLowerCase())))why.push('branded');
  if(PRECIOUS.test(t))why.push('priced on the metal');
  if(CUSTOM.test(t))why.push('custom made');
  if(outOfSeason(t,now))why.push('holiday too late or too early');
  return why;
}
/** 0-100: monthly sales, how close the price is to the crowd, and how much the supplier has sold. Unknown parts are skipped. */
export function score({sold,price,crowd_price,supplier_orders,supplier_rating}){
  const cap=v=>Math.max(0,Math.min(100,v)),known=v=>typeof v==='number'&&Number.isFinite(v);
  const parts=[known(sold)?cap(sold/12*10):null,
    known(price)&&crowd_price>0?cap(100-Math.abs(price-crowd_price)/crowd_price*100):null,
    known(supplier_orders)?cap(Math.log10(supplier_orders+1)*25):null,
    known(supplier_rating)?cap(supplier_rating/5*100):null].filter(v=>v!==null);
  return parts.length?Math.round(parts.reduce((a,b)=>a+b,0)/parts.length):null;
}

// Kún's flow: our listings with more than 3 views a week prove demand. The AliExpress store that sells that item
// usually sells more of the same kind, so read that store's best sellers and use their words as the next keywords.
/** Our listings worth following, most viewed first. shelf: [{item_id,title,views_30d,days}] */
export function winners(shelf,{perWeek=3}={}){
  return shelf.map(l=>({...l,views_week:Math.round((l.views_30d||0)/Math.max(1,Math.min(30,l.days||1))*70)/10}))
    .filter(l=>l.views_week>perWeek).sort((a,b)=>b.views_week-a.views_week);
}
const STOP=new Set('a an and the for with of to in on by from at as or new hot sale free shipping fast us usa lot set pack pcs pc piece pieces gift gifts cute best premium luxury quality top high great fashion style trendy small medium large size plus one inch inches cm mm black white red blue green pink purple yellow orange gray brown gold silver color'.split(' '));
/** "2024 New Women Wide Leather Western Belt Black" -> "women wide leather western" */
export function keywordFrom(title,max=4){
  const out=[];for(const w of String(title).toLowerCase().replace(/[^a-z0-9' ]+/g,' ').split(/\s+/)){
    if(w.length<2||STOP.has(w)||/\d/.test(w)||out.includes(w))continue;out.push(w);if(out.length>=max)break;}
  return out.join(' ');
}
/** A store's items -> keywords to scan next, best sellers first. items: [{title,sold,price}] */
export function keywordsFromStore(items,{minSold=10,maxPrice=15}={}){
  const seen=new Set();
  return items.filter(i=>i.sold>=minSold&&i.price<=maxPrice&&!CUSTOM.test(i.title)&&!FAMOUS.test(i.title)).sort((a,b)=>b.sold-a.sold)
    .map(i=>({keyword:keywordFrom(i.title),sold:i.sold})).filter(k=>k.keyword.includes(' ')&&!seen.has(k.keyword)&&seen.add(k.keyword));
}

/** What to do first. Finish what is half done before looking for more. */
export const WORK_ORDER=Object.freeze(['fix a listing a person complained about','reprice or end what the shelf rules name','publish saved drafts',
  'draft matched products','source products already found','scan keywords from stores behind our winners','scan keywords of the open holidays','scan everyday keywords']);
