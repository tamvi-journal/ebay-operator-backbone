// Made-up products, to watch the line run. Nothing opens a browser.
import {runOne} from './src/pipeline.mjs';
import {judge} from './src/shelf.mjs';
import {winners,keywordsFromStore} from './src/choose.mjs';
const yes=[true,true,true,true,true];
const fake={findSources:async p=>p.offers,lookAtPhotos:async(p,o)=>o.photo??yes,saveDraft:async()=>({}),publish:async p=>({outcome:p.outcome,item_id:'demo-item'})};
const base={title:'Women Blue Felt Hat',brand:'Unbranded',price:30,buyer_total:30,sold:200};
const offer={id:'offer-1',title:'Blue Felt Hat for Women',item_cost:8,source_shipping:2,stock:50};
for(const [name,p] of [
  ['goes live',{...base,offers:[offer],outcome:'live'}],
  ['famous brand',{...base,title:'Disney Blue Felt Hat',offers:[offer]}],
  ['bait price and a 10-pack',{...base,offers:[{...offer,max_per_shopper:1},{...offer,title:'10 Pcs Blue Felt Hat Women'}]}],
  ['photo shows another hat',{...base,offers:[{...offer,photo:[true,false,true,true,true]}]}],
  ['no profit left',{...base,offers:[{...offer,item_cost:15}]}],
  ['result unknown',{...base,offers:[offer],outcome:'timeout'}],
]){
  const r=await runOne({product:p,adapters:fake,buyer_shipping:0});
  console.log(name+'\n  '+r.log.map(x=>x.state+' ('+x.why+')').join('\n  '));
}
console.log('\nshelf');
for(const l of [{days:3,views:0,price:30,profit:9},{days:15,views:0,price:30,profit:9},{days:8,views:25,price:30,profit:9},{days:8,views:25,price:30,profit:5.5}])console.log(' ',JSON.stringify(l),'->',JSON.stringify(judge(l)));
console.log('\nnext keywords');
console.log(' ',winners([{item_id:'a',title:'hat',views_30d:20,days:14},{item_id:'b',title:'scarf',views_30d:2,days:20}]).map(w=>w.title+' '+w.views_week+' views a week').join(', '));
console.log(' ',keywordsFromStore([{title:'Women Felt Winter Hat Blue',sold:300,price:6},{title:'Knit Wool Scarf Long',sold:90,price:5}]));
