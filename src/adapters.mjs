// Connect these to eBay and AliExpress. Each one throws connect_me until you put your own function here.
const connect=name=>async()=>{throw Object.assign(new Error('connect_me:'+name),{code:'connect_me',detail:{name}});};
export const adapters={
  /** keyword -> [{id,title,price,buyer_total,sold,brand}]  what sells on eBay */
  scanMarket:connect('scanMarket'),
  /** product -> [{id,title,item_cost,source_shipping,stock,max_per_shopper}]  AliExpress offers, one row per option */
  findSources:connect('findSources'),
  /** product, offer -> [true,...]  answers to PHOTO_CHECK in match.mjs */
  lookAtPhotos:connect('lookAtPhotos'),
  /** product, offer, price -> {saved_ref} */
  saveDraft:connect('saveDraft'),
  /** product, offer, price -> {outcome:'live'|'ambiguous'|'refused',item_id} */
  publish:connect('publish'),
  /** -> [{item_id,title,days,views_30d,watchers,price}] */
  readShelf:connect('readShelf'),
};
