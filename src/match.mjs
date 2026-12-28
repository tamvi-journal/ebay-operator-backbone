const STOP=new Set('for and with the an of to in on new set pcs pc'.split(' '));
const words=s=>new Set(String(s??'').toLowerCase().replace(/[^a-z0-9 ]+/g,' ').split(/\s+/).filter(w=>w.length>1&&!STOP.has(w)));
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:null;};

/** How many pieces a title sells. "10 Pcs Cuban Bracelet" -> 10, "Set of 3" -> 3, otherwise 1. */
export function pieces(title){
  const m=/\b(\d{1,3})\s*-?\s*(?:pcs?|pieces?|packs?|pairs?)\b|\b(?:set|pack|lot|box) of (\d{1,3})\b/i.exec(String(title??''));
  return m?Math.max(1,Number(m[1]??m[2])):1;
}
/** AliExpress "new shopper" bait: the low price holds for one piece per shopper, so it is not a cost you can pay again. */
export const isBait=offer=>offer.max_per_shopper===1;

/** Cheap checks before anyone looks at photos. They can refuse an offer, never confirm it. */
export function refuse({keyword,market_prices,offer,ebay_title}){
  const why=[],title=words(offer.title),want=[...words(keyword)],m=median(market_prices);
  if(want.length&&want.filter(w=>title.has(w)||title.has(w.replace(/s$/,''))).length/want.length<0.6)why.push('title is about something else');
  if(isBait(offer))why.push('new-shopper bait price');
  if(m!==null&&offer.item_cost<m*0.15)why.push('too cheap: probably a part or an accessory');
  if(m!==null&&offer.item_cost>=m)why.push('costs as much as it sells for');
  if(ebay_title&&pieces(ebay_title)!==pieces(offer.title))why.push('different number of pieces');
  if(offer.stock===0)why.push('out of stock');
  if(typeof offer.source_shipping!=='number')why.push('no shipping price to the US for this option');
  return why;
}
/** What a person or an agent answers while looking at the photo of the exact option. All must be yes. */
export const PHOTO_CHECK=Object.freeze([
  'Is this the photo of the option we will order, not just the cover photo?',
  'Same design as the eBay listing?',
  'Same size and same material?',
  'Same number of pieces?',
  'The whole product, not a part, refill or accessory?',
]);
export const confirmed=answers=>PHOTO_CHECK.every((_,i)=>answers?.[i]===true);
