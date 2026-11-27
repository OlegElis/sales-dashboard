const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('dashboard.html','utf8');
class Element {
  constructor(){this.style={};this.dataset={};this.children=[];this.value='';this.textContent='';this.innerHTML='';this.classList={add(){},remove(){},toggle(){},contains(){return false;}};}
  appendChild(el){this.children.push(el);return el;}
  addEventListener(){} setAttribute(){} removeAttribute(){}
  querySelector(){return new Element();} querySelectorAll(){return [];}
  getContext(){return {};} getBoundingClientRect(){return {width:1200,height:800,top:0,bottom:800};}
}
const elements=new Map();const element=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
const document={getElementById:element,createElement:()=>new Element(),querySelectorAll:()=>[],querySelector:()=>new Element(),addEventListener(){},body:new Element()};
const Chart=function(el,config){this.config=config;this.data=config.data;this.destroy=()=>{};this.update=()=>{};this.resize=()=>{};};
const ctx={document,window:{addEventListener(){},devicePixelRatio:1},Chart,localStorage:{getItem(){return null;},setItem(){}},setTimeout(){},requestAnimationFrame(){},console};
vm.createContext(ctx);
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
for(const script of scripts)new vm.Script(script);
vm.runInContext(scripts.find(s=>s.includes('const SHEET_ID')),ctx);
vm.runInContext(scripts.find(s=>s.includes('function renderKanban')).replace(/\ninit\(\);\s*$/,''),ctx);
const run=code=>vm.runInContext(code,ctx);
const headers=['kind','id','deal_id','date','amount','manager_id','manager','source','source_name','service_group','service','stage_id','stage','branch','technical','crm_url','snapshot_at','contract_date','state','schema_version','expected_rows'];
const stamp='27.11.2026 07:35:06 (UTC+3)';
const row=(kind,id,extra={})=>headers.map(k=>String(({kind,id,deal_id:kind==='meeting'?'1':String(id),date:'2026-10-03',amount:kind==='deal'?200000:'',manager:'Тестовый Сотрудник',manager_id:'1',source:'OFB',stage_id:'C34:NEW',stage:'Встреча проведена',crm_url:`https://stopdolg.bitrix24.ru/crm/${kind==='meeting'?'type/1044':'deal'}/details/${id}/`,snapshot_at:stamp,...extra})[k]??''));
const withMeta=rows=>[...rows,headers.map(k=>String(({kind:'meta',id:'snapshot',date:'2026-11-27',snapshot_at:stamp,contract_date:'2026-01-01',schema_version:1,expected_rows:rows.length})[k]??''))];
ctx.input=withMeta([row('deal',1),row('meeting',11),row('meeting',12,{deal_id:'',manager:'Только Встречи',manager_id:'2',source:'AGB'}),row('portfolio',1,{date:'',amount:200000}),row('meeting',13,{deal_id:'',manager:'Технический Тест',technical:1})]);
run('allRows=adaptPulseRows(input);activeMop=null;allMops=[...new Set(allRows.filter(isStatRow).map(r=>r[COL.responsible]))];');
assert.equal(run('allRows.filter(isPaidRow).length'),1);
assert.equal(run('allRows.filter(r=>r[COL.dateCreated]).length'),3);
assert.equal(run('allRows.filter(sameDaySale).length'),1);
assert.equal(run('isTechMop("Технический Тест")'),true);
assert.equal(run('allRows.find(r=>r[COL.id]==="12")[COL.direction]'),'#2');
assert.equal(run('pulseStamp(pulseSnapshot.stamp)'),'27.11.2026, 11:35');
assert.throws(()=>run('adaptPulseRows(input.slice(1))'),/Неполная/);
const valid=ctx.input;ctx.input=withMeta([row('deal',1),row('deal',1)]);
assert.throws(()=>run('adaptPulseRows(input)'),/Повтор/);ctx.input=valid;
assert.equal(run('calcConversions(allRows,"Тестовый Сотрудник",2026,10).conv1'),100);
assert.equal(run('calcConversions(allRows,"Тестовый Сотрудник",2025,10).available'),false);
assert.equal(run('calcConversionsWindow(allRows,"Тестовый Сотрудник",2026,1).available'),false);
assert.equal(run('conversionValue(3,0)'),null);
run('activeYear=2026;activeMonths=new Set([10]);activeDay=null;render();');
assert.equal(element('m-deals').textContent,1);
assert.equal(element('m-meet1').textContent,1);assert.equal(element('m-meet2').textContent,1);
assert.equal(run('selectedMops.has("Только Встречи")'),true);
assert.match(element('rtbody').children.find(r=>r.innerHTML.includes('Только Встречи')).innerHTML,/>-<\/td>\s*$/);
run('buildIdCard(allRows.find(isPaidRow));');
run('renderPortfolio();');assert.match(element('p-summary').innerHTML,/1<\/b> карточек/);
assert.ok(!/daysSince|нет касания|Касание:|COL\.lastContact/.test(html));
assert.equal(run('allRows.filter(isPaidRow).reduce((s,r)=>s+parseSum(r[COL.sum]),0)'),200000);
run('openDayModal(3);');assert.match(element('day-modal-sub').textContent,/Сделок: 1/);
assert.match(element('day-meetings-wrap').innerHTML,/type\/1044\/details\/12/);
run('activeYear=2025;activeMonths=new Set([10]);render();');assert.equal(element('m-meet1').textContent,'нет данных');
if(process.env.PULSE_FEED){
 const feed=JSON.parse(fs.readFileSync(process.env.PULSE_FEED,'utf8'));ctx.input=feed.rows.map(r=>r.map(String));
 run('allRows=adaptPulseRows(input);activeYear=2026;activeMonths=new Set([10]);activeDay=null;render();');
 assert.equal(element('m-deals').textContent,129);
 assert.equal(run('allRows.filter(r=>isPaidRow(r)&&r[COL.datePaid].endsWith("10.2026")).reduce((s,r)=>s+parseSum(r[COL.sum]),0)'),23388000);
 assert.deepEqual([1,2,3,4].map(i=>element('m-meet'+i).textContent),[305,42,31,23]);
 const totals={};for(const r of feed.rows){if(!['deal','meeting','portfolio'].includes(r[0]))continue;totals[r[0]]=(totals[r[0]]||0)+1;}
 assert.equal(run('allRows.length'),Object.values(totals).reduce((a,b)=>a+b,0));
 run('renderPortfolio();');assert.match(element('p-summary').innerHTML,new RegExp(totals.portfolio+'<\\/b>'));
 if(process.env.PULSE_CSV){
   ctx.csv=fs.readFileSync(process.env.PULSE_CSV,'utf8');
   run('allRows=adaptPulseRows(parseCSV(csv));render();');
   assert.equal(element('m-deals').textContent,129);
   assert.deepEqual([1,2,3,4].map(i=>element('m-meet'+i).textContent),[305,42,31,23]);
   for(const [month,expected] of Object.entries(feed.report.months)){
     ctx.month=month;
     const actual=run(`(()=>{const r={deals:0,amount:0,meetings:0};allRows.forEach(v=>{const ds=v[isPaidRow(v)?COL.datePaid:COL.dateCreated];if(ds&&ds.slice(6)+'-'+ds.slice(3,5)===month){if(isPaidRow(v)){r.deals++;r.amount+=parseSum(v[COL.sum]);}else if(v._kind==='meeting')r.meetings++;}});return r;})()`);
     assert.deepEqual(JSON.parse(JSON.stringify(actual)),expected,'Monthly reconciliation '+month);
   }
   console.log('All exported months match the Google CSV feed');
 }
 console.log('Live snapshot:',JSON.stringify({counts:totals,october:{deals:129,sum:23388000,meetings:401,byDirection:[305,42,31,23]}}));
}
console.log('Pulse source: separate events, missing deal, no double count, own source/manager, technical staff, month coverage, UI totals, links, portfolio and partial-feed rejection passed');
