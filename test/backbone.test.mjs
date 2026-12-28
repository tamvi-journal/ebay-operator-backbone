import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {judgeEgress} from '../src/egress-gate.mjs';
import {openPaceGate} from '../src/pace-gate.mjs';
import {openObjectives} from '../src/objectives.mjs';
import {assertMove} from '../src/state-machine.mjs';
import {profitOf,lowestPrice,crowdTotal,priceFor} from '../src/price-frame.mjs';
import {whyNot,winners,keywordsFromStore,score} from '../src/choose.mjs';
import {refuse,pieces,confirmed} from '../src/match.mjs';
import {judge,lower} from '../src/shelf.mjs';
import {outOfSeason} from '../src/holidays.mjs';
import {adapters} from '../src/adapters.mjs';
import {runOne} from '../src/pipeline.mjs';
const file=n=>join(mkdtempSync(join(tmpdir(),'bb-')),n);
const code=c=>e=>e.code===c;

test('egress: own IP, own country, wrong country and unreadable exits are refused',()=>{
  const host={ip:'192.0.2.1',country:'AA'};
  assert.equal(judgeEgress({host,exit:{ip:'198.51.100.7',country:'US'},expectedCountry:'US'}).ok,true);
  assert.equal(judgeEgress({host,exit:host}).ok,false);
  assert.equal(judgeEgress({host,exit:{ip:'198.51.100.7',country:'AA'}}).ok,false);
  assert.equal(judgeEgress({host,exit:{ip:'198.51.100.7',country:'CA'},expectedCountry:'US'}).ok,false);
  assert.equal(judgeEgress({host,exit:null}).ok,false);
});
test('pace: needs a policy; one run at a time, a wait between runs, and a captcha holds until a person clears it',()=>{
  assert.throws(()=>openPaceGate({path:file('a.sqlite')}),code('invalid_pace_policy'));
  let t=Date.parse('2030-01-01T00:00:00Z');
  const g=openPaceGate({path:file('b.sqlite'),policy:{min_interval_minutes:60,max_per_day:3,lease_minutes:10},clock:()=>new Date(t)});
  g.acquire({key:'p',owner:'one'});
  assert.throws(()=>g.acquire({key:'p',owner:'two'}),code('pace_busy'));
  g.release({key:'p',owner:'one'});
  assert.throws(()=>g.acquire({key:'p',owner:'two'}),code('pace_cooldown'));
  t+=61*60000;g.acquire({key:'p',owner:'two'});g.release({key:'p',owner:'two',code:'captcha'});
  t+=48*3600000;assert.throws(()=>g.acquire({key:'p',owner:'one'}),code('pace_hold_manual'));
  g.clearHold({key:'p',reason:'a person solved it'});g.acquire({key:'p',owner:'one'});g.close();
});
test('objective: a claimed step is refused to others, and the same product counts once',()=>{
  const o=openObjectives({path:file('c.sqlite'),policy:{target:2},verifyCandidate:v=>({identity_key:v.candidate_id})});
  const a=o.claim({operation_id:'op1',store_alias:'s',owner:'one',kind:'match',subject:'Ring'});
  assert.throws(()=>o.claim({operation_id:'op2',store_alias:'s',owner:'two',kind:'match',subject:' ring '}),code('objective_step_claimed'));
  const v={run_id:'r',candidate_id:'x'};
  const r=o.record({operation_id:'op3',step_id:a.step_id,owner:'one',outcome:'done',verified:[v,v]});
  assert.equal(r.accepted.length,1);assert.equal(r.duplicates.length,1);assert.equal(r.objective.remaining,1);o.close();
});
test('states: no skipping ahead',()=>assert.throws(()=>assertMove('found','live'),code('invalid_transition')));
const cost={buyer_shipping:0,item_cost:8,source_shipping:2};
test('price: a missing cost throws; the lowest price leaves exactly the minimum profit',()=>{
  assert.throws(()=>profitOf({price:30,buyer_shipping:0,source_shipping:2}),code('missing_item_cost'));
  const p=lowestPrice(cost);assert.ok(profitOf({...cost,price:p})>=5);assert.ok(profitOf({...cost,price:p-0.02})<5);
  const q=lowestPrice({...cost,buyer_shipping:5});assert.ok(Math.abs(p-q-5)<0.011);
});
test('price: follow the crowd, weighted by sales; refuse when the crowd is too cheap',()=>{
  const comparables=[{buyer_total:30,sold:100},{buyer_total:80,sold:2}];
  assert.equal(crowdTotal(comparables),30);assert.equal(priceFor({...cost,comparables}).price,30);
  assert.equal(priceFor({...cost,comparables:[{buyer_total:20,sold:9}]}).ok,false);assert.equal(priceFor({...cost,comparables:[]}).ok,false);
});
test('choose: brand, metal, custom, few sales and price band are refused; lingerie has a lower floor',()=>{
  const ok={title:'Women Felt Hat',brand:'Unbranded',price:25,sold:50};
  assert.deepEqual(whyNot(ok),[]);
  for(const bad of [{brand:'Acme'},{title:'Star Wars hat'},{title:'925 ring'},{title:'Personalized hat'},{sold:5},{price:15},{price:70}])assert.equal(whyNot({...ok,...bad}).length,1);
  assert.deepEqual(whyNot({...ok,title:'Lace Bralette Women',price:13}),[]);
  assert.deepEqual(whyNot(ok,{moreBrands:['felt']}),['branded']);
});
test('holidays: a Christmas item is refused in December and in spring, taken in October',()=>{
  const at=d=>Date.parse(d+'T12:00:00Z');
  assert.equal(outOfSeason('christmas wreath',at('2030-12-15')),true);assert.equal(outOfSeason('christmas wreath',at('2030-04-01')),true);
  assert.equal(outOfSeason('christmas wreath',at('2030-10-20')),false);assert.equal(outOfSeason('felt hat',at('2030-12-15')),false);
});
test('store flow: more than 3 views a week wins; its store gives new keywords',()=>{
  assert.deepEqual(winners([{item_id:'a',views_30d:7,days:14},{item_id:'b',views_30d:6,days:14}]).map(w=>w.item_id),['a']);
  assert.deepEqual(keywordsFromStore([{title:'Knit Wool Scarf',sold:12,price:5},{title:'Felt Winter Hat',sold:300,price:6},{title:'Rare Old Hat',sold:2,price:6}]).map(k=>k.keyword),['felt winter hat','knit wool scarf']);
});
test('score: unknown parts are skipped',()=>{assert.equal(score({}),null);assert.equal(score({sold:120}),100);assert.ok(score({sold:120,price:60,crowd_price:30})<100);});
test('match: bait, 10-packs, parts and missing shipping are refused',()=>{
  const o={title:'Blue Felt Hat',item_cost:8,source_shipping:2},go=x=>refuse({keyword:'felt hat',market_prices:[30],ebay_title:'Women Felt Hat',offer:{...o,...x}});
  assert.deepEqual(go({}),[]);
  for(const bad of [{max_per_shopper:1},{title:'10 Pcs Felt Hat'},{item_cost:1},{item_cost:30},{source_shipping:undefined},{stock:0},{title:'Garden hose'}])assert.equal(go(bad).length,1);
  assert.deepEqual(['10 Pieces Rope','Set of 3 bowls','1 Pair Stockings','Hat 47x24'].map(pieces),[10,3,1,1]);
  assert.equal(confirmed([true,true,true,true]),false);assert.equal(confirmed([true,true,true,true,true]),true);
});
test('shelf: new stays, unseen ends at 14 days, no watcher ends at 30, reprice never breaks the profit floor',()=>{
  const l={days:8,views:25,watchers:0,price:18.99,profit:9};
  assert.equal(lower(18.99),17.99);assert.equal(judge(l).action,'reprice');assert.equal(judge({...l,days:3}).action,'keep');
  assert.equal(judge({...l,days:14,views:0}).action,'end');assert.equal(judge({...l,days:13,views:0}).action,'reprice');
  assert.equal(judge({...l,days:30}).action,'end');assert.equal(judge({...l,watchers:1}).action,'keep');
  assert.equal(judge({...l,profit:5.5}).action,'keep');assert.equal(judge({...l,profit:5.5,days:22}).action,'end');assert.equal(judge({...l,days_since_reprice:2}).action,'keep');
});
test('adapters ask to be connected',()=>assert.rejects(()=>adapters.scanMarket(),code('connect_me')));
test('an unknown publish result stops as ambiguous after one attempt',async()=>{
  let sent=0;const r=await runOne({product:{title:'Felt Hat',price:30,buyer_total:30,sold:50},buyer_shipping:0,adapters:{
    findSources:async()=>[{id:'1',title:'Felt Hat',item_cost:8,source_shipping:2}],lookAtPhotos:async()=>[true,true,true,true,true],saveDraft:async()=>({}),publish:async()=>{sent++;return {outcome:'timeout'};}}});
  assert.equal(r.state,'ambiguous');assert.equal(sent,1);
});
