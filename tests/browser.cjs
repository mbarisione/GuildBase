// Real browser acceptance: built files under /GuildBase/, fixtures never enter dist.
// LIVE_URL=https://mbarisione.github.io/GuildBase/ runs the same primary journey live.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const {once}=require('node:events');
const root=path.resolve(__dirname,'..');
const {personalMembers}=require('../web/app.js');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/site.json'),'utf8'));
fixture.history={has_comparison:true};fixture.last_success_at='2026-11-30T12:00:00Z';
fixture.events.forEach(e=>{e.observed_at='2026-11-30T12:00:00Z'});
fixture.events.push({id:'outside',member_id:'3',member_name:fixture.members[2].name,kind:'level',before:24,after:25,observed_at:'2026-11-30T12:00:00Z',detail:{}},
 {id:'yesterday',member_id:'1',member_name:fixture.members[0].name,kind:'level',before:24,after:25,observed_at:'2026-11-29T12:00:00Z',detail:{}});
fixture.events.push({...fixture.events[0]});
fixture.members[0].equipment=[{slot:'MAIN_HAND',item_id:25,name:'Worn Shortsword'}];
fixture.craftables=[{recipe_id:900,name:'Recipe 900',profession_id:164,profession:'Blacksmithing',
 crafted_item:{id:910,name:'Copper Dagger',quality:'RARE',item_level:12,required_level:5,armor:8,stats:[{name:'Stamina',value:3}]},reagents:[{item_id:2840,name:'Copper Bar',quantity:2}],crafters:[
 {id:'1',name:fixture.members[0].name},{id:'2',name:fixture.members[1].name}
]},{recipe_id:901,name:'Recipe 901',profession_id:202,profession:'Engineering',
 crafted_item:{id:911,name:'Copper Widget',quality:'UNCOMMON'},reagents:[{item_id:2840,name:'Copper Bar',quantity:1}],crafters:[
 {id:'1',name:fixture.members[0].name}
]}];
const mapping={version:1,players:[{id:'fixture-player',nickname:'Nickname di prova',character_ids:['1','2'],main_character_id:'2'}]};
let servedData=fixture,servedMapping=mapping;
let itemStatsCalls=0;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(/^\/item-stats\/\d+$/.test(url.pathname)){itemStatsCalls++;res.statusCode=404;return res.end();}
 if(['/GuildBase/data/site.json','/GuildBase/data/dashboard.json'].includes(url.pathname)){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(servedData));}
 if(url.pathname==='/GuildBase/data/players.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(servedMapping));}
 if(url.pathname==='/GuildBase/data/dungeons.json'){res.setHeader('Content-Type','application/json');return res.end(fs.readFileSync(path.join(root,'dungeons.json')));}
 if(url.pathname==='/GuildBase/service.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({api_url:null}));}
 const relative=url.pathname.slice('/GuildBase/'.length);const name=url.pathname==='/GuildBase/'?'index.html':url.pathname.startsWith('/GuildBase/')&&!relative.includes('..')&&fs.existsSync(path.join(root,'dist',relative))?relative:null;
 if(!name){res.statusCode=404;return res.end();}
 res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.svg')?'image/svg+xml':'text/html');
 res.end(fs.readFileSync(path.join(root,'dist',name)));
});
// Current shared-layout journey plus contributor recipe acceptance at phone/desktop widths.
const {check,go}=require('./ui-journey.cjs');
(async()=>{
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{for(const width of [320,390,1440]){
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<700,hasTouch:width<700});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/GuildBase/`,{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Non ora',exact:true}).click();
  await page.reload({waitUntil:'networkidle'});await page.waitForFunction(()=>state.data&&shared.catalog&&!shared.busy);
  assert.equal(await page.locator('#onboarding').isVisible(),false);
  await go(page,'characters');await page.locator('#edit-selection').click();
  await page.locator('#selection-options input').first().check();await page.getByRole('button',{name:'Salva selezione',exact:true}).click();
  await page.locator('#selection-form').waitFor({state:'hidden'});
  await check(page);await require('./polish-journey.cjs')(page,{fixture:true});
  for(const theme of ['light','dark']){
   if(await page.locator('html').getAttribute('data-theme')!==theme)await page.locator('#theme-toggle').click();
   await require('./polish-journey.cjs')(page,{fixture:true});
   await go(page,'professions');await page.getByRole('link',{name:'Oggetti craftabili',exact:true}).click();
   assert.equal(new URL(page.url()).hash,'#professions/craftables');
   const search=page.getByRole('searchbox',{name:'Cerca un oggetto craftabile'});
   await search.fill('  DAGGER  ');assert.equal(await page.locator('.craftable-row').count(),1);
   const row=await page.locator('.craftable-row').innerText();assert.match(row,/Copper Dagger/);assert.match(row,/Blacksmithing/);assert.doesNotMatch(row,/Copper Bar/);
   assert.match(await page.locator('.craftable-tooltip').first().innerText(),/2 \u00d7 Copper Bar/);
   for(const member of fixture.members.slice(0,2))assert.ok(row.includes(member.name));
   assert.equal(await page.locator('.craftable-name').getAttribute('data-quality'),'RARE');
   assert.equal(await page.locator('.craftable-name').evaluate(name=>getComputedStyle(name).color),theme==='light'?'rgb(0, 87, 168)':'rgb(101, 180, 255)');
   itemStatsCalls=0;await page.locator('.craftable-name').click();
   await page.waitForFunction(()=>document.querySelector('.craftable-tooltip-stats')?.innerText.includes('Livello oggetto'));
   assert.equal(itemStatsCalls,0);
   const tooltipText=await page.locator('.craftable-tooltip').first().innerText();
   assert.match(tooltipText,/12/);assert.match(tooltipText,/2 \u00d7 Copper Bar/);assert.doesNotMatch(tooltipText,/Professione/);
   const profession=page.locator('#craftable-profession');
   await search.fill('');await profession.selectOption({label:'Engineering'});
   assert.equal(await page.locator('.craftable-row').count(),1);assert.match(await page.locator('.craftable-row').innerText(),/Engineering/);
   await profession.selectOption({label:'Tutte le professioni'});assert.equal(await page.locator('.craftable-row').count(),2);
   await search.fill('not present');assert.equal(await page.locator('.craftable-row').count(),0);
   assert.match(await page.locator('#craftable-results').innerText(),/Nessun oggetto/);
   await search.fill('');assert.equal(await page.locator('.craftable-row').count(),2);await require('./tooltip-journey.cjs')(page);
   await page.reload({waitUntil:'networkidle'});await page.locator('.craftable-row').first().waitFor();
   assert.equal(await page.locator('#craftables-page').isVisible(),true);
   if(width<700&&await page.locator('#sidebar-toggle').getAttribute('aria-expanded')==='true')await page.locator('#sidebar-toggle').click();
   await page.getByRole('link',{name:'Punteggi',exact:true}).click();assert.equal(new URL(page.url()).hash,'#professions');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  assert.deepEqual(errors,[]);await context.close();console.log(`PASS current navigation and recipe search/crafters/reagents/reload/themes at ${width}px`);
 }}finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1});
