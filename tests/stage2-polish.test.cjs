const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {priceAxis,priceSeries}=require('../web/app.js');
test('adaptive price axis bounds flat, tiny and large copper series without invented prices',()=>{
 for(const values of [[0],[1,2],[57,57],[100,101],[17000,73000],[]]){
  const a=priceAxis(values);assert.ok(a.ticks.length>=3&&a.ticks.length<=6);
  assert.ok(a.max>a.min);for(const n of values)assert.ok(a.min<=n&&n<=a.max);
  assert.ok(a.ticks.every(Number.isSafeInteger));
 }
 const p=priceSeries([{observed_at:'2026-12-01T10:00:00Z',copper:57},{observed_at:'2026-12-01T11:00:00Z',copper:57}]);
 assert.ok(p.every(v=>v.copper===57&&Number.isFinite(v.y)));
});
function context(){const c=vm.createContext({module:{exports:{}},URL,Date,Map,Set,setTimeout,clearTimeout,console});vm.runInContext(fs.readFileSync('web/app.js','utf8'),c);return c;}
test('item refresh coalesces, retains newer source observation and cannot restore expired account data',async()=>{
 const c=context();vm.runInContext(`shared.me={account_id:'fixture'}; auction.results=[{id:17056,name:'Light Feather',copper:20,observed_at:'2026-12-08T10:00:00Z'}];
 var calls=0, release; renderAuction=()=>{}; rememberPrices=()=>{};
 readKnownAuction=async(path,onData)=>{calls++; await new Promise(resolve=>release=()=>{onData({items:[{id:17056,copper:9,observed_at:'2026-12-07T10:00:00Z'}]});resolve()});};
 var button={disabled:false}, feedback={textContent:''};var first=refreshQuote({id:17056},button,feedback);var second=refreshQuote({id:17056},button,feedback);`,c);
 assert.equal(vm.runInContext('calls',c),1);assert.equal(vm.runInContext('first===second',c),true);vm.runInContext('release()',c);await vm.runInContext('first',c);assert.equal(vm.runInContext('auction.results[0].copper',c),20);
 vm.runInContext(`var pending=refreshQuote({id:17056},button,feedback);accountGeneration++;shared.me=null;auction.results=[];release();`,c);await vm.runInContext('pending',c);assert.equal(vm.runInContext('auction.results.length',c),0);
});
test('failed quote check retains usable quote and reports failure beside its refresh control',async()=>{
 const c=context();vm.runInContext(`shared.me={account_id:'fixture'};auction.results=[{id:7067,copper:42}];readKnownAuction=async()=>{throw Error('Fonte non disponibile')};var button={disabled:false},feedback={textContent:''};var pending=refreshQuote({id:7067},button,feedback);`,c);await vm.runInContext('pending',c);
 assert.equal(vm.runInContext('auction.results[0].copper',c),42);assert.match(vm.runInContext('feedback.textContent',c),/Ultimo prezzo conservato/);assert.equal(vm.runInContext('button.disabled',c),false);
});
