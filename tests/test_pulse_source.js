const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('dashboard.html','utf8');
assert.equal((html.match(/id="segment-filters"/g)||[]).length,1);
assert.match(html,/<div class="view-tabs no-print">\s*<span[^>]*>Статистика<\/span>\s*<div class="segment-filters" id="segment-filters"[^>]*><\/div>\s*<div class="view-actions">/);
assert.doesNotMatch(html,/vtab-portfolio|id="portfolio-section"|function renderPortfolio|function switchView/);
class Element {
  constructor(){this.style={};this.dataset={};this.children=[];this.value='';this.textContent='';this.innerHTML='';this.classList={add(){},remove(){},toggle(){},contains(){return false;}};}
  appendChild(el){this.children.push(el);return el;}
  addEventListener(){} setAttribute(){} removeAttribute(){}
  querySelector(){return new Element();} querySelectorAll(){return [];}
  getContext(){return {};} getBoundingClientRect(){return {width:1200,height:800,top:0,bottom:800};}
}
const elements=new Map();const element=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
const domReady=[],documentClicks=[];
const document={getElementById:element,createElement:()=>new Element(),querySelectorAll:()=>[],querySelector:()=>new Element(),addEventListener(event,handler,capture){if(event==='DOMContentLoaded')domReady.push(handler);if(event==='click')documentClicks.push({handler,capture});},body:new Element()};
const Chart=function(el,config){this.config=config;this.data=config.data;this.destroy=()=>{};this.update=()=>{};this.resize=()=>{};};
const ctx={document,window:{addEventListener(){},devicePixelRatio:1},Chart,localStorage:{getItem(){return null;},setItem(){}},setTimeout(){},requestAnimationFrame(){},console};
vm.createContext(ctx);
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
for(const script of scripts)new vm.Script(script);
vm.runInContext(scripts.find(s=>s.includes('const SHEET_ID')),ctx);
vm.runInContext(scripts.find(s=>s.includes('function renderDynVolume')).replace(/\ninit\(\);\s*$/,''),ctx);
const run=code=>vm.runInContext(code,ctx);
// Capture runs before a checkbox change can replace the filter's DOM nodes.
const outsideClick=documentClicks.find(x=>x.handler.name==='closeSegmentFiltersOutside');
assert.ok(outsideClick,'Filter menus register outside-click dismissal');
assert.equal(outsideClick.capture,true);
const inside={},outside={},menu={open:true,contains:target=>target===inside};
document.querySelectorAll=selector=>selector==='#segment-filters details[open]'&&menu.open?[menu]:[];
run('segmentFilters.products.add("ВКИ");');
outsideClick.handler({target:inside});
assert.equal(menu.open,true,'Clicking inside keeps multi-selection open');
outsideClick.handler({target:outside});
assert.equal(menu.open,false,'Clicking outside dismisses the menu');
assert.equal(run('segmentFilters.products.has("ВКИ")'),true,'Dismissal preserves selection');
run('segmentFilters.products.clear();');
document.querySelectorAll=()=>[];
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
assert.equal(run('allRows.filter(r=>r._kind==="portfolio").length'),1);
assert.ok(!/daysSince|нет касания|Касание:|COL\.lastContact/.test(html));
assert.equal(run('allRows.filter(isPaidRow).reduce((s,r)=>s+parseSum(r[COL.sum]),0)'),200000);
run('openDayModal(3);');assert.match(element('day-modal-sub').textContent,/Сделок: 1/);
run('printReport();'); // Printing still works without switching to the removed portfolio view.
assert.match(element('day-meetings-wrap').innerHTML,/type\/1044\/details\/12/);
run('activeYear=2025;activeMonths=new Set([10]);render();');assert.equal(element('m-meet1').textContent,'нет данных');
const expectedYears=Array.from({length:new Date().getFullYear()-2020},(_,i)=>2021+i);
assert.deepEqual(Array.from(run('getAvailableYears()')),expectedYears);
ctx.input=withMeta([2021,2022,2023].map(y=>row('deal',y,{date:y+'-02-03'})));
run('allRows=adaptPulseRows(input);buildYearBtns();buildChartYearBtns();');
assert.deepEqual(element('year-btns').children.map(b=>b.textContent),expectedYears);
assert.deepEqual(element('dyn-year-btns').children.map(b=>b.textContent),['Все',...expectedYears.map(String)]);
element('year-btns').children.find(b=>b.textContent===2021).onclick();
assert.equal(run('activeYear'),2021);
assert.equal(run('activeMonths.size'),0);
assert.equal(run('activeDay'),null);
assert.equal(element('m-deals').textContent,1);
assert.equal(element('m-meet1').textContent,'нет данных');
assert.equal(element('m-fot').textContent,'-');
element('dyn-year-btns').children.find(b=>b.textContent==='2022').onclick();
element('dyn-year-btns').children.find(b=>b.textContent==='2023').onclick();
assert.deepEqual(Array.from(run('myChart.data.labels')),['Фев 22','Фев 23']);
assert.deepEqual(Array.from(run('myChart.data.labels.map((_,i)=>myChart.data.datasets.filter(d=>d.type==="bar").reduce((s,d)=>s+d.data[i],0))')),[1,1]);
element('dyn-year-btns').children.find(b=>b.textContent==='Все').onclick();
assert.equal(run('myChart.data.labels.length'),3);
assert.deepEqual([1,2,3,4].map(i=>run(`directionLabel('#${i}')`)),['OFBFL','AGBFL','R-BFL','OP-BFL']);
assert.equal(run("namedDirections('Конв. #1 + Конв. #2-4')"),'Конв. OFBFL + Конв. AGBFL / R-BFL / OP-BFL');
const lateLabel=new Element();lateLabel.dataset.directionLabel='#2-4';
document.querySelectorAll=selector=>selector==='[data-direction-label]'?[lateLabel]:[];
domReady.forEach(handler=>handler());
assert.equal(lateLabel.textContent,'AGBFL / R-BFL / OP-BFL','Labels in help/settings parsed after the main script');
document.querySelectorAll=()=>[];
ctx.input=withMeta([
 row('deal',1,{branch:'vatutina',amount:100000}),row('deal',2,{branch:'lineynaya',amount:200000,source:'Источник не найден'}),
 row('deal',3,{branch:'',amount:300000}),row('meeting',11,{branch:'lineynaya'}),
 row('meeting',12,{branch:'vatutina'}),row('meeting',13,{branch:'online',deal_id:''}),
 row('meeting',14,{branch:'vatutina',manager:'Технический Тест',technical:1}),
 row('deal',4,{branch:'vatutina',date:'2026-09-03'}),row('portfolio',1,{branch:'vatutina',date:''})
]);
run('allRows=adaptPulseRows(input);activeYear=2026;activeMonths=new Set([10]);activeDay=null;render();');
assert.equal(element('m-deals').textContent,3,'Unknown source sales are retained');
const branchHtml=element('branch-table').innerHTML;
assert.match(branchHtml,/<td>Ватутина<\/td><td>1<\/td><td>1<\/td>/);
assert.match(branchHtml,/<td>Линейная<\/td><td>1<\/td><td>1<\/td>/);
assert.match(branchHtml,/<td>Онлайн<\/td><td>1<\/td><td>0<\/td>/);
assert.match(branchHtml,/<td>Не определён<\/td><td>0<\/td><td>1<\/td>/);
assert.match(branchHtml,/<td>Итого<\/td><td>3<\/td><td>3<\/td>/);
assert.match(branchHtml,/600 тыс\./);
run('renderDynConversion();');
assert.deepEqual(Array.from(run('myChart.data.datasets.map(d=>d.label)')),['OFBFL','AGBFL','R-BFL','OP-BFL']);
run('selectedMops.clear();render();');
assert.match(element('branch-table').innerHTML,/<td>Итого<\/td><td>0<\/td><td>0<\/td>/);
run('activeYear=2025;render();');
assert.match(element('branch-table').innerHTML,/<td>Ватутина<\/td><td>нет данных<\/td>/);
// New columns are additive: old feeds still load, while exact product/agent fields
// become available only after a complete extended snapshot.
assert.equal(run('extendedFeed()'),false);
assert.equal(run('filterOptions("products").length'),0);
assert.match(element('segment-filters').innerHTML,/data-agent-scope="without" disabled/,'Missing agent data is not classified as no agent');
const detailed=(id,extra={},fields={})=>[...row('deal',id,{service_group:'БФЛ',service:'Банкротство',branch:'vatutina',...extra}),
 fields.type||'Банкротство (БФЛ)',fields.typeId||'SALE',fields.origin||'product',JSON.stringify(fields.products||['Банкротство']),fields.agentId||'',fields.agent||''];
ctx.input=withMeta([
 detailed(101,{amount:250000},{products:['Банкротство','ВКИ','ВКИ'],agentId:'10',agent:'Агент А'}),
 detailed(102,{service:'Реструктуризация',amount:300000},{products:['Реструктуризация долгов гражданина']}),
 detailed(103,{service_group:'Прочие услуги',service:'ВКИ',source:'AGB',amount:50000},{products:['ВКИ'],agentId:'20',agent:'Агент Б',type:'Разовая услуга',typeId:'OTHER'}),
 detailed(104,{service_group:'Внесудебное банкротство',service:'Внесудебное банкротство',branch:'lineynaya',manager_id:'2',manager:'Второй Менеджер',amount:70000},{products:['Банкротство через МФЦ'],typeId:'3'}),
 row('meeting',11,{branch:'lineynaya'}),row('meeting',12,{branch:'vatutina',manager_id:'2',manager:'Второй Менеджер',source:'AGB',deal_id:'101'}),
 row('portfolio',101,{date:''})
]);
run('allRows=adaptPulseRows(input);activeYear=2026;activeMonths=new Set([10]);activeDay=null;chartYears.clear();activeMop=null;render();');
assert.equal(run('extendedFeed()'),true);
const bad=JSON.parse(JSON.stringify(ctx.input));bad[0][24]='not json';ctx.bad=bad;
assert.throws(()=>run('adaptPulseRows(bad)'),/товар/);
run('allRows=adaptPulseRows(input);');
assert.equal(element('m-deals').textContent,4);
const baseFot=element('m-fot').textContent;
assert.notEqual(baseFot,'-');
const saleIds=()=>Array.from(run('filteredStatRows().filter(isPaidRow).map(r=>r[COL.id])'));
run('segmentFilters.products.add("ВКИ");applySegmentFilters();');
assert.deepEqual(saleIds(),['101','103']);
assert.equal(run('filteredStatRows().filter(isPaidRow).reduce((s,r)=>s+parseSum(r[COL.sum]),0)'),300000,'Full contract amount, no duplicated products');
assert.equal(element('m-conv1').textContent,'-');assert.equal(element('m-fot').textContent,'-');
assert.equal(run('filteredStatRows().filter(r=>r._kind==="meeting").length'),2,'Meetings have no products');
run('segmentFilters.products.add("Реструктуризация долгов гражданина");segmentFilters.groups.add("БФЛ");applySegmentFilters();');
assert.deepEqual(saleIds(),['101','102'],'Product OR, group AND; restructuring remains BFL');
run('segmentFilters.services.add("Реструктуризация");applySegmentFilters();');
assert.deepEqual(saleIds(),['102']);
run('resetSegmentFilters();segmentFilters.sources.add("AGB");applySegmentFilters();');
assert.deepEqual(saleIds(),['103']);
assert.deepEqual(Array.from(run('filteredStatRows().filter(r=>r._kind==="meeting").map(r=>r[COL.id])')),['12'],'Meeting source is its own source');
run('segmentFilters.managers.add("2");applySegmentFilters();');
assert.deepEqual(saleIds(),[]);assert.equal(element('m-meet2').textContent,1);
run('resetSegmentFilters();segmentFilters.branches.add("vatutina");segmentFilters.managers.add("1");applySegmentFilters();');
assert.deepEqual(saleIds(),['101','102','103']);assert.equal(element('m-meet1').textContent,0);
run('resetSegmentFilters();segmentFilters.types.add("Разовая услуга");applySegmentFilters();');
assert.deepEqual(saleIds(),['103']);
run('resetSegmentFilters();segmentFilters.managers.add("1");applySegmentFilters();');
assert.equal(run('payrollSegmented()'),false,'Manager filter retains payroll rules');
// Buttons select the entire agent directory, independent of a search in the popup.
const scopeButton=mode=>({dataset:{agentScope:mode},hasAttribute(){return false;}});
run('resetSegmentFilters();');
element('segment-filters').onclick({target:{closest:()=>scopeButton('with')}});
assert.deepEqual(saleIds(),['101','103']);
element('segment-filters').onclick({target:{closest:()=>scopeButton('without')}});
assert.deepEqual(saleIds(),['102','104']);
run('resetSegmentFilters();');
assert.equal(element('m-deals').textContent,4);assert.equal(element('m-fot').textContent,baseFot);
assert.deepEqual(Array.from(run('myChart.data.datasets.filter(d=>d.type==="bar").map(d=>d.data[0])')),[2,1,1]);
assert.deepEqual(Array.from(run('myChart.data.datasets.find(d=>d.label==="С агентом").data')),[2]);
assert.equal(run('myChart.data.datasets.find(d=>d.label==="С агентом").yAxisID'),'y');
assert.notEqual(run('myChart.data.datasets.find(d=>d.label==="С агентом").stack'),run('myChart.data.datasets.find(d=>d.type==="bar").stack'));
run('myChart.config.options.onClick(null,[{datasetIndex:3,index:0}]);');
assert.match(element('day-modal-sub').textContent,/Сделок: 2/);
assert.match(element('day-deals-wrap').innerHTML,/details\/101/);assert.doesNotMatch(element('day-deals-wrap').innerHTML,/details\/102/);
run('myChartDaily.config.options.onClick(null,[{datasetIndex:3,index:2}]);');
assert.match(element('day-modal-sub').textContent,/Сделок: 2/);
run('activeMonths.clear();render();myChartDaily.config.options.onClick(null,[{datasetIndex:3,index:275}]);');
assert.match(element('day-modal-sub').textContent,/Сделок: 2/);
run('toggleAgentLine();');assert.equal(run('myChart.data.datasets.some(d=>d.label==="С агентом")'),false);
run('toggleAgentLine();activeMonths=new Set([10]);render();');
assert.equal(run('allRows.filter(r=>r._kind==="portfolio").length'),1,'Filters do not reclassify portfolio');
console.log('Filters: product OR / dimension AND, canonical BFL, own meeting fields, unavailable conversion/payroll, agent selection, stacked totals and clickable agent line passed');
if(process.env.PULSE_FEED){
 const feed=JSON.parse(fs.readFileSync(process.env.PULSE_FEED,'utf8'));ctx.input=feed.rows.map(r=>r.map(String));
 ctx.proposedCsv=[feed.headers,...feed.rows].map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n');
 assert.deepEqual(JSON.parse(JSON.stringify(run('parseCSV(proposedCsv)'))),ctx.input,'Extended feed survives CSV quotes, commas and product JSON');
 run('allRows=adaptPulseRows(input);activeYear=2026;activeMonths=new Set([10]);activeDay=null;render();');
 assert.equal(element('m-deals').textContent,129);
 assert.equal(run('allRows.filter(r=>isPaidRow(r)&&r[COL.datePaid].endsWith("10.2026")).reduce((s,r)=>s+parseSum(r[COL.sum]),0)'),23388000);
 assert.deepEqual([1,2,3,4].map(i=>element('m-meet'+i).textContent),[305,42,31,23]);
 assert.match(element('branch-table').innerHTML,/<td>Ватутина<\/td><td>188<\/td><td>52<\/td>/);
 assert.match(element('branch-table').innerHTML,/<td>Линейная<\/td><td>205<\/td><td>72<\/td>/);
 assert.match(element('branch-table').innerHTML,/<td>Онлайн<\/td><td>8<\/td><td>5<\/td>/);
 const totals={};for(const r of feed.rows){if(!['deal','meeting','portfolio'].includes(r[0]))continue;totals[r[0]]=(totals[r[0]]||0)+1;}
 assert.equal(run('allRows.length'),Object.values(totals).reduce((a,b)=>a+b,0));
 assert.equal(run('allRows.filter(r=>r._kind==="portfolio").length'),totals.portfolio);
 if(process.env.PULSE_CSV){
   ctx.csv=fs.readFileSync(process.env.PULSE_CSV,'utf8');
   run('allRows=adaptPulseRows(parseCSV(csv));render();');
   assert.equal(element('m-deals').textContent,129);
   assert.deepEqual([1,2,3,4].map(i=>element('m-meet'+i).textContent),[305,42,31,23]);
   const googleRows=run('parseCSV(csv)');
   assert.equal(googleRows.length,feed.rows.length);
   const norm=r=>Array.from(r,(v,i)=>i===4?Math.round(run(`parseSum(${JSON.stringify(String(v))})`)*100):String(v));
   const byId=new Map(googleRows.map(r=>[r[0]+':'+r[1],norm(r)]));
   for(const r of feed.rows)assert.deepEqual(byId.get(r[0]+':'+r[1]),norm(r),'Google row '+r[0]+':'+r[1]);
   for(const [month,expected] of Object.entries(feed.report.months)){
     ctx.month=month;
     const actual=run(`(()=>{const r={deals:0,amount:0,meetings:0};allRows.forEach(v=>{const ds=v[isPaidRow(v)?COL.datePaid:COL.dateCreated];if(ds&&ds.slice(6)+'-'+ds.slice(3,5)===month){if(isPaidRow(v)){r.deals++;r.amount+=parseSum(v[COL.sum]);}else if(v._kind==='meeting')r.meetings++;}});return r;})()`);
     assert.deepEqual(JSON.parse(JSON.stringify(actual)),expected,'Monthly reconciliation '+month);
   }
   console.log('All exported months match the Google CSV feed');
 }
 if(process.env.PULSE_DASHBOARD){
   const local=JSON.parse(fs.readFileSync(process.env.PULSE_DASHBOARD,'utf8').split('<script>const DATA = ')[1].split(';</script>')[0]);
   assert.equal(local.meta.generated,feed.report.snapshot);
   const actual=run('allRows.filter(isStatRow).map(r=>[r._kind,r[COL.id],r._dealId,r[isPaidRow(r)?COL.datePaid:COL.dateCreated],Math.round(parseSum(r[COL.sum])*100),r._managerId,r[COL.responsible],r._source,r[6],r._group,r._service,r._stageId,r[COL.dealStage],r._branch])');
   const ds=d=>d.slice(8,10)+'.'+d.slice(5,7)+'.'+d.slice(0,4);
   const expected=[...local.deals.map(r=>['deal',String(r.id),String(r.id),ds(r.date),Math.round(r.sum*100),String(r.manager_id),r.manager,r.source,r.source_name,r.group,r.service,r.stage_id,r.stage,r.branch]),
     ...local.meetings.filter(r=>r.conducted).map(r=>['meeting',String(r.id),String(r.deal_id||''),ds(r.date),0,String(r.manager_id||''),r.manager||'Не указан',r.source,r.source_name,'','',r.stage,r.stage_name||'Проведена',r.branch])];
   const sort=rows=>rows.sort((a,b)=>(a[0]+':'+a[1]).localeCompare(b[0]+':'+b[1]));
   assert.deepEqual(sort(JSON.parse(JSON.stringify(actual))),sort(expected),'Canonical Pulse rows and Google-backed UI rows');
   const fields=JSON.parse(JSON.stringify(run('allRows.filter(isPaidRow).map(r=>[r[COL.id],r._type,r._typeId,r._groupOrigin,r._products,r._agentId,r._agent])')));
   for(const r of local.deals){
     const products=[...new Set((r.products||[]).map(p=>String(p.label||'').replace(/\s+/g,' ').trim()).filter(Boolean))].sort();
     const agent=String(r.agent_id||'');
     assert.deepEqual(fields.find(v=>v[0]===String(r.id)),[String(r.id),r.type||'Без типа',String(r.type_id||''),r.group_origin||'',products,agent,agent?(local.meta.agents.labels[agent]||''):''],'Filter fields '+r.id);
   }
   const control=local.deals.filter(r=>r.date>='2026-01-01'&&r.date<'2026-11-01');
   assert.deepEqual([control.length,control.reduce((n,r)=>n+r.sum,0),control.filter(r=>r.term).length],[1033,215257790,32]);
   for(const year of expectedYears){
     run(`activeYear=${year};activeMonths=new Set();activeDay=null;render();`);
     const deals=local.deals.filter(r=>r.date.startsWith(year+'-')&&!local.meta.technical_ids.includes(String(r.manager_id)));
     assert.equal(element('m-deals').textContent,deals.length,'Visible annual total '+year);
   }
   console.log('All deal/meeting IDs, dates, sums, managers, sources, services, stages and branches match the local Pulse; all annual UI totals match');
 }
 console.log('Live snapshot:',JSON.stringify({counts:totals,october:{deals:129,sum:23388000,meetings:401,byDirection:[305,42,31,23]}}));
}
console.log('Pulse source: separate events, missing deal, no double count, own source/manager, technical staff, month coverage, UI totals, links, portfolio and partial-feed rejection passed');
