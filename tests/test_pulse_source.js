const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('dashboard.html','utf8');
assert.equal((html.match(/id="segment-filters"/g)||[]).length,1);
assert.ok(/<details class="cockpit-menu" id="filter-panel">[\s\S]*?<div class="segment-filters" id="segment-filters"/.test(html), "All filters share the header panel");
assert.doesNotMatch(html,/vtab-portfolio|id="portfolio-section"|function renderPortfolio|function switchView/);
class Element {
  constructor(){this.style={setProperty(k,v){this[k]=v;}};this.dataset={};this.children=[];this.value='';this.textContent='';this.innerHTML='';this.classList={add(){},remove(){},toggle(){},contains(){return false;}};}
  appendChild(el){this.children.push(el);return el;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  showModal(){this.open=true;} close(){this.open=false;}
  focus(){}
  addEventListener(){} setAttribute(){} removeAttribute(){}
  querySelector(){return new Element();} querySelectorAll(){return [];}
  getContext(){return {};} getBoundingClientRect(){return {width:1200,height:800,top:0,bottom:800};}
}
const elements=new Map();const element=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
const domReady=[],documentClicks=[],documentKeys=[];
const document={getElementById:element,createElement:()=>new Element(),querySelectorAll:()=>[],querySelector:()=>new Element(),addEventListener(event,handler,capture){if(event==='DOMContentLoaded')domReady.push(handler);if(event==='click')documentClicks.push({handler,capture});if(event==='keydown')documentKeys.push(handler);},body:new Element()};
const Chart=function(el,config){this.config=config;this.data=config.data;this.destroy=()=>{};this.update=()=>{};this.resize=()=>{};};
const intervals=[];
const ctx={document,window:{addEventListener(){},devicePixelRatio:1},Chart,localStorage:{getItem(){return null;},setItem(){}},setTimeout(){},setInterval(fn,ms){intervals.push({fn,ms});},requestAnimationFrame(){},queueMicrotask:fn=>fn(),console};
ctx.openPulseModal=id=>{element(id).showModal();element(id).classList.add('open');};ctx.closePulseModal=id=>{element(id).close();element(id).classList.remove('open');};
ctx.PulsePlans=ctx.window.PulsePlans=require('../pulse-plans');
ctx.PulseMotivation=ctx.window.PulseMotivation=require('../pulse-motivation');
ctx.PulsePayroll=ctx.window.PulsePayroll=require('../pulse-payroll');
ctx.PulsePlanStore=ctx.window.PulsePlanStore=require('../pulse-plan-store');
vm.createContext(ctx);
for(const asset of ['pulse-plans-view.js','pulse-motivation-view.js'])vm.runInContext(fs.readFileSync(asset,'utf8'),ctx);
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
for(const script of scripts)new vm.Script(script);
vm.runInContext(scripts.find(s=>s.includes('const SHEET_ID')),ctx);
vm.runInContext(scripts.find(s=>s.includes('function renderDynVolume')).replace(/\ninit\(\);\s*$/,''),ctx);
const run=code=>vm.runInContext(code,ctx);
assert.equal(run('agentLine'),false,'Agents are off by default');
assert.equal(run('conversionClass(45,65,45)'), 'pa');
assert.equal(run('conversionClass(65,65,45)'), 'pg');
assert.equal(run('conversionClass(44,65,45)'), 'pr');
assert.equal(run('conversionClass(null,25,15)'), 'pn');
assert.equal(run('activeMop'),null,'First load has no isolated manager before init reads its previous state');
// Capture runs before a checkbox change can replace the filter's DOM nodes.
const outsideClick=documentClicks.find(x=>x.handler.name==='closeCockpitMenusOutside');
assert.ok(outsideClick,'Filter menus register outside-click dismissal');
assert.equal(outsideClick.capture,true);
const inside={},outside={},menu={open:true,contains:target=>target===inside};
document.querySelectorAll=selector=>selector==='.cockpit-menu[open]'&&menu.open?[menu]:[];
run('segmentFilters.products.add("ВКИ");');
outsideClick.handler({target:inside});
assert.equal(menu.open,true,'Clicking inside keeps multi-selection open');
outsideClick.handler({target:outside});
assert.equal(menu.open,false,'Clicking outside dismisses the menu');
assert.equal(run('segmentFilters.products.has("ВКИ")'),true,'Dismissal preserves selection');
const escape=documentKeys.find(handler=>handler.name==='closeCockpitMenuOnEscape');
let focused=false,handled=false;
menu.open=true;menu.querySelector=selector=>selector==='summary'?{focus:()=>{focused=true;}}:null;
const originalQuery=document.querySelector;
document.querySelector=selector=>selector==='.cockpit-menu[open]'&&menu.open?menu:null;
escape({key:'Escape',preventDefault:()=>{handled=true;}});
assert.equal(menu.open,false,'Escape dismisses the filters');
assert.ok(focused&&handled,'Escape restores focus to the filter button');
assert.equal(run('segmentFilters.products.has("ВКИ")'),true);
document.querySelector=originalQuery;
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
const historicalInput=withMeta([row('deal',1),row('meeting',11,{date:'2025-10-03'}),row('meeting',12,{date:'2025-11-03'}),row('meeting',13,{date:'2025-12-03'})]);
historicalInput.at(-1)[17]='2025-04-01';ctx.input=historicalInput;
run('allRows=adaptPulseRows(input);');
assert.equal(run('calcConversions(allRows,"Тестовый Сотрудник",2025,3).available'),false);
assert.equal(run('calcConversions(allRows,"Тестовый Сотрудник",2025,4).available'),true);
assert.equal(run('calcConversionsWindow(allRows,"Тестовый Сотрудник",2026,1).available'),true);
assert.equal(run('calcConversionsWindow(allRows,"Тестовый Сотрудник",2026,2).available'),true);
ctx.input=valid;run('allRows=adaptPulseRows(input);');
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
for(const [year,month,days] of [[2026,2,28],[2024,2,29],[2026,11,30],[2026,10,31]]){
 run(`activeYear=${year};activeMonths=new Set([${month}]);renderDailyChart();`);
 const daily=run('myChartDaily'),ticks=daily.config.options.scales.x.ticks;
 assert.equal(daily.data.labels.length,days);
 assert.equal(ticks.callback(0,0),'1','First day stays labelled');
 assert.equal(ticks.callback(days-1,days-1),String(days),'Last day stays labelled for '+days+'-day months');
}
run('activeYear=2026;activeMonths=new Set([10]);render();');
assert.match(element('day-meetings-wrap').innerHTML,/type\/1044\/details\/12/);
run('activeYear=2025;activeMonths=new Set([10]);render();');assert.equal(element('m-meet1').textContent,'нет данных');
const expectedYears=Array.from({length:new Date().getFullYear()-2020},(_,i)=>2021+i);
assert.deepEqual(Array.from(run('getAvailableYears()')),expectedYears);
ctx.input=withMeta([2021,2022,2023].map(y=>row('deal',y,{date:y+'-02-03'})));
run('allRows=adaptPulseRows(input);browsePeriodTab("year");buildChartYearBtns();');
assert.deepEqual(element('period-options').children.map(b=>Number(b.innerHTML.match(/<strong>(\d+)<\/strong>/)[1])),expectedYears);
assert.deepEqual(element('dyn-year-btns').children.map(b=>b.textContent),['12 мес.','Все',...expectedYears.map(String)]);
element('period-options').children[0].onclick();
assert.deepEqual(Array.from(run('periodYears()')),[2021]);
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
run('activeYears.clear();dailyGrain="day";');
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
assert.match(branchHtml,/<td>Ватутина<\/td><td>1<\/td><td[^>]*>.*?всего 1<\/span><\/td>/);
assert.match(branchHtml,/<td>Линейная<\/td><td>1<\/td><td[^>]*>.*?всего 1<\/span><\/td>/);
assert.match(branchHtml,/<td>Онлайн<\/td><td>1<\/td><td[^>]*>.*?всего 0<\/span><\/td>/);
assert.match(branchHtml,/<td>Не определён<\/td><td>0<\/td><td[^>]*>.*?всего 1<\/span><\/td>/);
assert.match(branchHtml,/<td>Итого<\/td><td>3<\/td><td[^>]*>.*?всего 3<\/span><\/td>/);
assert.match(branchHtml,/600 тыс\./);
assert.match(branchHtml,/>OFBFL<\/th>.*>AG\/R\/OP<\/th>/);
ctx.branchInput=withMeta([
 row('deal',21,{branch:'vatutina',source:'OFB'}),row('deal',22,{branch:'lineynaya',source:'OP'}),
 row('deal',23,{branch:'vatutina',source:'Источник не найден'}),
 row('meeting',31,{branch:'vatutina',source:'OFB'}),row('meeting',32,{branch:'lineynaya',source:'OFB'}),
 row('meeting',33,{branch:'lineynaya',source:'AGB'}),row('meeting',34,{branch:'lineynaya',source:'R'})
]);
const splitBranches=JSON.parse(run('JSON.stringify((()=>{const r=adaptPulseRows(branchInput);return branchSummary(r.filter(isPaidRow),r.filter(r=>r._kind==="meeting"));})())'));
assert.deepEqual(splitBranches.map(b=>[b.key,b.deals,b.meetings,b.p1,b.c1,b.p24,b.c24]),[['vatutina',2,1,1,1,0,0],['lineynaya',1,3,0,1,1,2]],'Each event retains its own branch and channel; unknown sources stay in totals only');
run('(()=>{const r=adaptPulseRows(branchInput);renderBranchSummary(r.filter(isPaidRow),r.filter(r=>r._kind==="meeting"),true);})();');
assert.match(element('branch-table').innerHTML,/<tfoot>.*>50%<\/td><td[^>]*>50%<\/td>/,'Channel totals are ratios of sums, not average branch percentages');
run('render();');
run('setChartMode("conversion");');
assert.deepEqual(Array.from(run('myChart.data.datasets.map(d=>d.label)')),['OFBFL','AG/R/OP','Ср. конверсия']);
run('setChartMode("volume");');
run('selectedMops.clear();render();');
assert.match(element('branch-table').innerHTML,/<td>Итого<\/td><td>0<\/td><td[^>]*>.*?всего 0<\/span><\/td>/);
run('activeYear=2025;render();');
assert.match(element('branch-table').innerHTML,/<td>Ватутина<\/td><td>нет данных<\/td>/);
// New columns are additive: old feeds still load, while exact product/agent fields
// become available only after a complete extended snapshot.
assert.equal(run('extendedFeed()'),false);
assert.equal(run('filterOptions("products").length'),0);
run('document.getElementById("filter-panel").open=true;filterSection="agents";renderSegmentFilters();');
assert.equal(element('filter-agent-without').disabled,true,'Missing agent data is not classified as no agent');
assert.equal(element('filter-value-list').children.length,0);
run('document.getElementById("filter-panel").open=false;');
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
run('toggleAgentLine();');
ctx.input[0][27]='';ctx.input[0][28]='Тестов <тест>';
run('allRows=adaptPulseRows(input);openDayModal(3);');
assert.equal(run('allRows[0][COL.clientName]'),'Тестов <тест>');
assert.match(element('day-deals-wrap').innerHTML,/Тестов &lt;тест&gt;/);
assert.match(element('day-deals-wrap').innerHTML,/С агентом/);
assert.match(element('day-deals-wrap').innerHTML,/Без агента/);
assert.match(run('agentBadge(allRows[0])'),/Агент А/);
assert.equal(run('agentBadge(allRows.find(r=>r._kind==="meeting"))'),'');
assert.equal(run('allRows[1][COL.clientName]'),'Сделка 102');
assert.match(run('buildIdCard(allRows[0])'),/Тестов &lt;тест&gt;/);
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
run('closeDayModal();myChartDaily.config.options.onClick(null,[{datasetIndex:0,index:2}]);');
assert.equal(element('day-overlay').open,true,'A chart click opens the day card');
assert.equal(element('day-modal-title').textContent,'3 октября 2026');
const chartDayHtml=element('chart-day-detail').innerHTML;
assert.deepEqual([...chartDayHtml.matchAll(/data-chart-deal="(\d+)"/g)].map(match=>match[1]).sort(),['101','102','103','104']);
assert.match(chartDayHtml,/Тестов &lt;тест&gt;/);
assert.match(chartDayHtml,/Реструктуризация долгов гражданина/);
assert.equal(run('activeDay'),null,'Inspecting a bar keeps the report period');
run('closeDayModal();selectReportDay(3);');
assert.equal(run('activeDay'),3,'The day button still selects the cutoff');
run('selectReportDay(3);');
assert.equal(run('activeDay'),null);
run('toggleAgentLine();');assert.equal(run('myChart.data.datasets.some(d=>d.label==="С агентом")'),false);
run('toggleAgentLine();activeMonths=new Set([10]);render();');
assert.equal(run('allRows.filter(r=>r._kind==="portfolio").length'),1,'Filters do not reclassify portfolio');
// Every rendered line has a reversible legend control; toggles only affect charts.
const chartData=name=>JSON.parse(JSON.stringify(run(`${name}.data.datasets`)));
const originalMonthly=chartData('myChart'),originalDaily=chartData('myChartDaily');
const originalTotals=[element('m-deals').textContent,element('m-sum').textContent,element('m-fot').textContent];
for(const [chart,legend] of [['myChart','dyn-legend']]){
 for(const line of chartData(chart).filter(d=>d.type==='line')){
  const label=JSON.stringify(line.label),dataBefore=chartData(chart);
  assert.ok(element(legend).innerHTML.includes(run(`htmlText(JSON.stringify(${label}))`)),'Legend controls '+line.label);
  run(`toggleChartLine(${label});`);
  assert.ok(!chartData(chart).some(d=>d.label===line.label),'Hide '+line.label);
  assert.match(element(legend).innerHTML,/aria-pressed="false"/,'Hidden line remains available in legend');
  run(`toggleChartLine(${label});`);
  assert.deepEqual(chartData(chart),dataBefore,'Restore '+line.label);
 }
}
run('toggleChartLine("Ср. чек");toggleDailyLayer("plan");activeMonths.clear();render();');
assert.ok(!chartData('myChart').some(d=>d.label==='Ср. чек'));
assert.ok(!chartData('myChartDaily').some(d=>d.layer==='plan'),'Year view retains daily visibility');
assert.deepEqual(Object.keys(run('myChart.config.options.scales')),['y','x'],'One scale per mode');
run('segmentFilters.products.add("ВКИ");applySegmentFilters();');
assert.ok(!chartData('myChartDaily').some(d=>d.layer==='plan'),'Filters retain line visibility');
run('resetSegmentFilters();activeMonths=new Set([10]);toggleChartLine("Ср. чек");toggleDailyLayer("plan");render();');
assert.deepEqual(chartData('myChart'),originalMonthly);
assert.deepEqual(chartData('myChartDaily'),originalDaily);
assert.deepEqual([element('m-deals').textContent,element('m-sum').textContent,element('m-fot').textContent],originalTotals);
run('setChartMode("conversion");');
const conversionLines=chartData('myChart');
for(const line of conversionLines)run(`toggleChartLine(${JSON.stringify(line.label)});`);
assert.equal(chartData('myChart').length,0,'All conversion lines can be hidden');
run('setChartMode("volume");setChartMode("conversion");');
assert.equal(chartData('myChart').length,0,'Mode switches preserve hidden conversion lines');
for(const line of conversionLines)run(`toggleChartLine(${JSON.stringify(line.label)});`);
assert.deepEqual(chartData('myChart'),conversionLines);
run('setChartMode("volume");');
for(const line of originalDaily.filter(d=>d.type==='line'))run(`toggleDailyLayer(${JSON.stringify(line.layer)});`);
assert.ok(chartData('myChartDaily').every(d=>d.type==='bar'),'All daily lines can be hidden, bars remain');
assert.equal(run('myChartDaily.config.options.scales.y2.display'),false,'Empty cumulative scale hides');
run('setDailyGrain("year");');
assert.ok(chartData('myChartDaily').every(d=>d.type==='bar'),'Annual view shows grouped bars by default');
run('setDailyGrain("day");');
for(const line of originalDaily.filter(d=>d.type==='line'))run(`toggleDailyLayer(${JSON.stringify(line.layer)});`);
run('activeMonths=new Set([10]);render();');
assert.deepEqual(chartData('myChartDaily'),originalDaily);
console.log('Chart lines: all legend toggles, reversible datasets, period/filter/mode persistence, hidden axes and unchanged totals passed');
assert.equal(run('myChart.data.datasets.find(d=>d.label==="С агентом").borderColor'),'#00838f');
assert.ok(!run('dailyEnabled.has("agent")'));run('toggleDailyLayer("agent");');
assert.equal(run('myChartDaily.data.datasets.find(d=>d.label==="С агентом").borderColor'),'#00838f');
run('toggleDailyLayer("agent");');
assert.notEqual(run('AGENT_LINE_COLOR'),'#7c3aed');
// Acquisition costs use the same whole-direction numerators and denominators as the big Pulse.
const costsInput=ctx.input;
ctx.costFinance={version:1,currency:'RUB',grain:'month',read_at:'2026-11-26T15:46:01Z',from:'2026-09',to:'2026-11',months:{
 '2026-09':{cpo:10000,cpoFot:10000,meetFot:10000},'2026-10':{cpo:90000,cpoFot:60000,meetFot:30000},'2026-11':{cpo:0,cpoFot:0,meetFot:0}}};
ctx.input=withMeta([...costsInput.filter(r=>r[0]!=='meta'),row('meeting',15,{technical:1,source:'OP',manager:'Технический',manager_id:'9'}),row('meeting',16,{source:'AVR'})]);
ctx.input.at(-1).length=28;ctx.input.at(-1)[27]=JSON.stringify(ctx.costFinance);
run('allRows=adaptPulseRows(input);activeYear=2026;activeMonths=new Set([10]);activeDay=null;render();');
assert.deepEqual(Array.from(run('(()=>{const p=unitMonths(["2026-10"])[0];return [p.n,p.bfl,p.conducted,...UNIT_METRICS.map(([k])=>p[k])];})()')),[4,2,3,225,450,300,150,300,100]);
assert.equal(run('unitCombine(unitMonths(["2026-09","2026-10"])).cpo'),250,'Ratio of total costs and total deals, not average of monthly prices');
assert.equal(run('unitMonths(["2026-09"])[0].cpo'),null,'No sales denominator');
assert.equal(run('unitMonths(["2025-10"])[0].cpo'),null,'Missing expense month is not zero');
assert.equal(run('unitMonths(["2025-10"])[0].conducted'),null,'Old meeting history is unavailable');
assert.equal(run('unitMonths(["2026-10"],{segmented:true})[0].cpo'),null);
assert.equal(run('unitMonths(["2026-10"],{day:1})[0].n'),0);
assert.equal(run('unitMonths(["2026-10"],{day:1})[0].costs'),null,'Partial past month has no allocated expenses');
assert.equal(run('unitMonths(["2026-11"],{day:27})[0].costs.cpo'),0,'Current month through CRM cutoff is allowed');
assert.equal(run('unitMonths(["2026-11"],{day:26})[0].costs'),null);
assert.equal(run('unitMonths(["2026-12"])[0].costs'),null,'Future expenses are not actual costs');
assert.equal(run('unitPrices({n:2,bfl:1,conducted:1,costs:{cpo:0,cpoFot:0,meetFot:0}}).cpo'),0);
assert.equal(run('unitPrices({n:2,bfl:1,conducted:1,costs:{cpo:-1000,cpoFot:0,meetFot:0}}).cpo'),-5,'Expense refunds retain their sign');
assert.ok(run('parseFinancePayload("bad").error'));
assert.ok(run('parseFinancePayload(JSON.stringify({...costFinance,currency:"USD"})).error'));
assert.equal((element('unit-cost-summary').innerHTML.match(/data-unit-card=/g)||[]).length,3);
assert.doesNotMatch(html,/unit-cost-controls|setCostMode|toggleCostLines|Линии стоимости/);
run('setChartMode("cost");');
const initialCostLines=chartData('myChart').filter(d=>d.unitCost);
assert.deepEqual(initialCostLines.map(d=>d.unitCost),['cpo','cpoBfl']);
for(const [key,label] of JSON.parse(run('JSON.stringify(UNIT_METRICS)'))){
 assert.ok(element('dyn-legend').innerHTML.includes(label),'All six costs stay available in the legend');
 const wasVisible=initialCostLines.some(d=>d.unitCost===key);
 run(`toggleChartLine(${JSON.stringify(label)});`);
 assert.equal(chartData('myChart').some(d=>d.unitCost===key),!wasVisible);
 assert.ok(chartData('myChart').filter(d=>d.unitCost).every(d=>d.yAxisID==='y'&&d.spanGaps===false));
 run(`toggleChartLine(${JSON.stringify(label)});`);
}
assert.deepEqual(chartData('myChart').filter(d=>d.unitCost),initialCostLines);
for(const line of initialCostLines)run(`toggleChartLine(${JSON.stringify(line.label)});`);
assert.ok(!chartData('myChart').some(d=>d.unitCost));
assert.equal(run('myChart.config.options.scales.y.display'),false);
for(const line of initialCostLines)run(`toggleChartLine(${JSON.stringify(line.label)});`);
assert.ok(!chartData('myChartDaily').some(d=>d.unitCost),'No daily allocation of monthly costs');
run('segmentFilters.managers.add("1");applySegmentFilters();');
assert.ok(!chartData('myChart').some(d=>d.unitCost));
assert.equal(run('unitCombine(selectedCostMonths()).cpo'),null);
ctx.input=costsInput;run('allRows=adaptPulseRows(input);resetSegmentFilters();setChartMode("volume");');
const savedModes=[];ctx.localStorage.setItem=(key,value)=>savedModes.push([key,value]);
run('setChartMode("average");setChartMode("unknown");');
assert.equal(run('chartMode'),'average');assert.deepEqual(savedModes.at(-1),['opora_dyn_mode_v1','average']);
run('setChartMode("volume");');
console.log('Acquisition costs: six metrics, weighted totals, technical BFL meetings, missing/partial/future data, refunds and independent lines passed');
console.log('Filters: product OR / dimension AND, canonical BFL, own meeting fields, unavailable conversion/payroll, agent selection, stacked totals and clickable agent line passed');
if(process.env.PULSE_FEED){
 const feed=JSON.parse(fs.readFileSync(process.env.PULSE_FEED,'utf8'));ctx.input=feed.rows.map(r=>r.map(String));
 ctx.proposedCsv=[feed.headers,...feed.rows].map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n');
 assert.deepEqual(JSON.parse(JSON.stringify(run('parseCSV(proposedCsv)'))),ctx.input,'Extended feed survives CSV quotes, commas and product JSON');
 run('allRows=adaptPulseRows(input);activeYear=2026;activeMonths=new Set([10]);activeDay=null;render();');
 assert.equal(element('m-deals').textContent,129);
 assert.equal(run('allRows.filter(r=>isPaidRow(r)&&r[COL.datePaid].endsWith("10.2026")).reduce((s,r)=>s+parseSum(r[COL.sum]),0)'),23388000);
 assert.deepEqual([1,2,3,4].map(i=>element('m-meet'+i).textContent),[305,42,31,23]);
 assert.match(element('branch-table').innerHTML,/<td>Ватутина<\/td><td>188<\/td><td[^>]*>.*?всего 52<\/span><\/td>/);
 assert.match(element('branch-table').innerHTML,/<td>Линейная<\/td><td>205<\/td><td[^>]*>.*?всего 72<\/span><\/td>/);
 assert.match(element('branch-table').innerHTML,/<td>Онлайн<\/td><td>8<\/td><td[^>]*>.*?всего 5<\/span><\/td>/);
 if(process.env.PULSE_CORE){
   const big=require(process.env.PULSE_CORE),finance=JSON.parse(feed.rows.find(r=>r[0]==='meta')[27]);
   const canonical={meta:{today:feed.rows.find(r=>r[0]==='meta')[3],meetings_from:feed.rows.find(r=>r[0]==='meta')[17]},
     deals:feed.rows.filter(r=>r[0]==='deal').map(r=>({date:r[3],sum:r[4],group:r[9]})),
     meetings:feed.rows.filter(r=>r[0]==='meeting').map(r=>({date:r[3],source:r[7],conducted:true})),
     finance:{...finance,months:Object.fromEntries(Object.entries(finance.months).map(([k,v])=>[k,{...v,cpf:0,marketing:0,revenue:0}]))}};
   const keys=Object.keys(feed.report.months).filter(k=>k<=canonical.meta.today.slice(0,7));
   for(const key of keys){
     const [year,month]=key.split('-').map(Number),end=key===canonical.meta.today.slice(0,7)?canonical.meta.today:key+'-'+String(new Date(year,month,0).getDate()).padStart(2,'0');
     const expected=big.unitEconomics(canonical,{from:key+'-01',to:end}).total;
     const actual=run(`unitMonths([${JSON.stringify(key)}],{segmented:false})[0]`);
     for(const metric of ['n','bfl','conducted','cpo','cpoBfl','cpmt','cpoFot','cpoFotBfl','cpmtFot'])assert.equal(actual[metric],expected[metric],'Big Pulse parity '+key+' '+metric);
   }
   const ytd=big.unitEconomics(canonical,{from:'2026-01-01',to:canonical.meta.today}).total;
   const ours=run('unitCombine(unitMonths(Array.from({length:Number(pulseSnapshot.date.slice(5,7))},(_,i)=>"2026-"+String(i+1).padStart(2,"0")),{segmented:false}))');
   for(const key of ['cpo','cpoBfl','cpmt','cpoFot','cpoFotBfl','cpmtFot'])assert.equal(ours[key],ytd[key],'Big Pulse YTD '+key);
   console.log('All six acquisition costs match big Pulse for '+keys.length+' months and year to date');
   console.log('October costs:',JSON.stringify(run('unitMonths(["2026-10"],{segmented:false})[0]')));
 }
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
   ctx.localMeetingsFrom=local.meta.meetings_from;
   const actual=run('allRows.filter(r=>isStatRow(r)&&(isPaidRow(r)||r[COL.dateCreated].slice(6)+"-"+r[COL.dateCreated].slice(3,5)+"-"+r[COL.dateCreated].slice(0,2)>=localMeetingsFrom)).map(r=>[r._kind,r[COL.id],r._dealId,r[isPaidRow(r)?COL.datePaid:COL.dateCreated],Math.round(parseSum(r[COL.sum])*100),r._managerId,r[COL.responsible],r._source,r[6],r._group,r._service,r._stageId,r[COL.dealStage],r._branch])');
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

// Product plans, embedded products, independent time scales and client names.
ctx.input=withMeta([
 detailed(101,{amount:250000},{products:['Банкротство','ВКИ','ВКИ']}),
 detailed(102,{date:'2026-11-05',amount:300000},{products:['Реструктуризация долгов гражданина','Адвокатский запрет (ОБ)']}),
 detailed(103,{service_group:'Прочие услуги',service:'ВКИ',amount:50000},{products:['ВКИ']}),
 detailed(104,{service_group:'Внесудебное банкротство',service:'Внесудебное банкротство',amount:70000},{products:['Банкротство через МФЦ']}),
 row('meeting',11),row('meeting',12,{date:'2026-11-05'})
]);
ctx.input[0][29]='Тестов Иван Иванович';ctx.input[4][29]='Клиентов Пётр <Проверка>';
const packet={version:1,owner:'Тестовый Сотрудник',days:[['2026-10-03',2,400000],['2026-11-05',1,500000]]};
ctx.input[0][30]=JSON.stringify(packet);ctx.input.at(-1)[30]=JSON.stringify({version:1,as_of:'2026-11-27',basis:'paid_due',scope:'three',currency:'RUB',parts:1,count:3,minor:900000});
run('allRows=adaptPulseRows(input);periodMops=[];selectedMops.clear();Object.values(segmentFilters).forEach(s=>s.clear());activeMop=null;activeYear=2026;activeMonths=new Set([10]);activeDay=null;settings.productPlans={};chartLast12=false;chartYears.clear();hiddenChartLines.clear();dynGrain="month";dailyGrain="day";render();');
assert.equal(run('collectionTotal(["Тестовый Сотрудник"]).value'),4000);
run('openDayModal(3);');
assert.match(element('day-deals-wrap').innerHTML,/Тестов Иван Иванович/);
assert.match(element('day-meetings-wrap').innerHTML,/Клиентов Пётр &lt;Проверка&gt;/);
run('segmentFilters.products.add("ВКИ");applySegmentFilters();');
assert.equal(element('m-deals').textContent,2,'Both standalone and embedded VKI contracts count once');
assert.equal(element('m-deals-sub').textContent,'план не задан');
assert.match(element('product-composition').textContent,/Отдельно: 1 · в БФЛ: 1/);
assert.equal(run('collectionTotal(["Тестовый Сотрудник"]).value'),null,'Collections have no product attribution');
run('settings.productPlans={"2026-10":{"ВКИ":5}};render();');
assert.equal(element('m-deals-sub').textContent,'из 5');
assert.equal(element('pp-deals').textContent,'40%');
assert.equal(run('PLAN_TOTAL'),100,'Product target does not replace payroll/general settings');
assert.equal(run('myChartDaily.data.datasets.find(d=>d.layer==="plan").data.at(-1)'),5);
ctx.planKeyCase={'2026-10':{'Юр. услуги / ВКИ [тест] #1':8}};
assert.deepEqual(JSON.parse(run('JSON.stringify(productPlansForFirebase(productPlansForFirebase(planKeyCase),true))')),ctx.planKeyCase,'Legacy product names survive import');
assert.doesNotMatch(html,/id="product-plan-editor"|id="settings-save"/,'Former settings editor removed');
run('settings.productPlans["2026-10"]["ВКИ"]=0;render();');assert.equal(element('m-deals-sub').textContent,'из 0');
assert.equal(run('productTarget("ВКИ",["2026-10","2026-11"]).target'),null,'Missing month is not zero');
run('segmentFilters.products.clear();activeMonths=new Set([10,11]);render();');
const barSum=chart=>chart.data.datasets.filter(d=>d.type==='bar').reduce((n,d)=>n+d.data.reduce((a,b)=>a+(b||0),0),0);
assert.equal(barSum(run('myChartDaily')),run('Object.values(monthSalesSeries(2026,11).dailyDeals).reduce((a,b)=>a+b,0)'));
run('setDailyGrain("month");');assert.equal(run('myChartDaily.data.labels.length'),12);assert.equal(barSum(run('myChartDaily')),4);
run('setDailyGrain("year");');assert.equal(run('myChartDaily.data.labels.length'),expectedYears.length);assert.equal(barSum(run('myChartDaily')),4);
run('toggleChartLine("БФЛ");setDailyGrain("month");setDynGrain("year");');
assert.equal(run('chartLineVisible("БФЛ")'),false,'Service selection survives both scale switches');
assert.equal(run('myChartDaily.data.datasets.some(d=>d.label==="БФЛ")'),true,'History legend and daily layers are independent');
run('hiddenChartLines.clear();setChartMode("volume");setDynGrain("year");');
assert.deepEqual(Array.from(run('myChart.data.labels')),['2026']);assert.equal(barSum(run('myChart')),4);
run('setChartMode("average");');assert.equal(run('myChart.data.datasets.find(d=>d.label==="Ср. чек").data[0]'),168,'Annual check is total amount / all contracts');
run('setDynGrain("day");setChartMode("volume");');assert.equal(barSum(run('myChart')),4);
run('setChartMode("cost");');assert.equal(run('myChart.data.datasets.length'),0);assert.match(element('dyn-legend').innerHTML,/Расходы заданы за месяц/);
run('setDynGrain("month");setDailyGrain("day");setChartMode("volume");');
const badCollections=JSON.parse(JSON.stringify(ctx.input));badCollections[0][30]=JSON.stringify({...packet,days:[['2026-10-03',2,1]]});ctx.badCollections=badCollections;
assert.ok(run('adaptPulseRows(badCollections);pulseSnapshot.collections.error'),'Invalid collection parts are unavailable, never a false zero');
console.log('Products: own monthly targets, missing/zero plans, embedded/standalone contracts; three graph scales, weighted annual check, preserved legend, full names and collections passed');

const withPayments=JSON.parse(JSON.stringify(ctx.input));
const payment=(paid,refund=0,count=1)=>({paid_minor:paid,refund_minor:refund,paid_count:paid?1:0,refund_count:refund?1:0,invoice_count:count,other_currencies:0,last_paid_date:paid?'2026-11-01':''});
[payment(10000000),payment(30000000),payment(5000000,1000000,2),payment(0,0,0)].forEach((p,i)=>withPayments[i][31]=JSON.stringify(p));
withPayments[1][18]='terminated';
withPayments.at(-1)[31]=JSON.stringify({version:1,available:true,as_of:'2026-11-27',currency:'RUB',basis:'current_invoice_status',deals:4,paid_minor:45000000,refund_minor:1000000});
ctx.paymentInput=withPayments;
run('allRows=adaptPulseRows(paymentInput);activeYear=2026;activeMonths=new Set([10]);openDayModal(3);');
const paymentsHtml=element('day-deals-wrap').innerHTML;
assert.match(paymentsHtml,/Оплачено \/ остаток/);
assert.match(paymentsHtml,/>100[\s\u00a0]000 ₽<\/strong> · 40%/);
assert.match(paymentsHtml,/Остаток: 150[\s\u00a0]000 ₽/);
assert.match(paymentsHtml,/Возвраты: 10[\s\u00a0]000 ₽/,'Refund does not silently reduce paid total');
assert.match(paymentsHtml,/Связанные счета не найдены/);
assert.match(run('dealPaymentCell(allRows.find(r=>r[COL.id]==="102"))'),/100%.*проверить возврат/);
assert.doesNotMatch(element('day-meetings-wrap').innerHTML,/Оплачено \/ остаток/,'A meeting does not inherit payments');
assert.match(element('day-payment-note').textContent,/27\.11\.2026.*за всё время/);
assert.match(html,/<dialog class="day-overlay modal-shell" id="day-overlay"/);
const corruptPayments=JSON.parse(JSON.stringify(withPayments));corruptPayments[0][31]='';ctx.corruptPayments=corruptPayments;
assert.equal(run('adaptPulseRows(corruptPayments);pulseSnapshot.payments.available'),false);
assert.equal(run('adaptPulseRows(corruptPayments).filter(isPaidRow).length'),4,'Missing payment part keeps sales intact');
assert.match(run('dealPaymentCell(adaptPulseRows(corruptPayments)[0])'),/Нет данных/);
console.log('Deal payments: partial/full/zero/missing, separate refunds, terminated review, all-time slice, unchanged sales and wider day list passed');

// Channel-only agent selection uses meetings from unpaid contracts too.
const agentMeeting=(id,state,agent='',extra={})=>{const r=row('meeting',id,extra);while(r.length<33)r.push('');r[32]=JSON.stringify({state,agent_id:agent});return r;};
ctx.agentInput=withMeta([detailed(501,{}, {agentId:'10'}),detailed(502,{},{}),
 agentMeeting(601,'with','10',{deal_id:'501'}),agentMeeting(602,'with','20',{deal_id:'999'}),
 agentMeeting(603,'without'),agentMeeting(604,'unknown','',{deal_id:''})]);
ctx.agentInput.at(-1)[32]=JSON.stringify({version:1,basis:'linked_deal_current',counts:{with:2,without:1,unknown:1}});
run('Object.values(segmentFilters).forEach(v=>v.clear());activeYears.clear();activeYear=2026;activeMonths=new Set([10]);activeDay=null;activeMop=null;allRows=adaptPulseRows(agentInput);channelAgentMode="all";render();');
assert.equal(element('m-meet1').textContent,4);assert.equal(element('m-conv1').textContent,'50%');
const allMetrics=[element('m-deals').textContent,element('m-sum').textContent,element('m-fot').textContent];
run('setChannelAgentMode("with");');
assert.equal(element('m-meet1').textContent,2);assert.equal(element('m-deal1').textContent,1);assert.equal(element('m-conv1').textContent,'50%');
assert.match(element('channel-note').textContent,/Не определено: 1/);
assert.deepEqual([element('m-deals').textContent,element('m-sum').textContent,element('m-fot').textContent],allMetrics);
run('setChannelAgentMode("without");');
assert.equal(element('m-meet1').textContent,1);assert.equal(element('m-conv1').textContent,'100%');
run('segmentFilters.agents.add("10");setChannelAgentMode("all");');
assert.equal(element('m-meet1').textContent,1);assert.equal(element('m-deal1').textContent,1);
const missingAgentPart=JSON.parse(JSON.stringify(ctx.agentInput));missingAgentPart[2][32]='';ctx.badAgents=missingAgentPart;
run('segmentFilters.agents.clear();allRows=adaptPulseRows(badAgents);setChannelAgentMode("with");');
assert.equal(element('m-conv1').textContent,'-');assert.equal(element('m-deals').textContent,2);
assert.match(element('channel-note').textContent,/ещё не загружена/);
run('allRows=adaptPulseRows(agentInput);setChannelAgentMode("all");');
// OKS is the status recorded on deals with an agent. The meeting denominator stays separate.
const oksDeal=(id,status,agentId='10')=>{
  const deal=detailed(id,{}, {agentId});
  while(deal.length<33)deal.push('');
  if(status)deal[32]=JSON.stringify({agent_oks:status});
  return deal;
};
ctx.oksInput=withMeta([oksDeal(801,'yes'),oksDeal(802,'no','20'),oksDeal(803,'empty'),oksDeal(804,'',''),
  agentMeeting(805,'with','10',{deal_id:'801'})]);
ctx.oksInput.at(-1)[32]=JSON.stringify({version:1,basis:'linked_deal_current',
  counts:{with:1,without:0,unknown:0},agent_oks:{yes:1,no:1,empty:1}});
run('allRows=adaptPulseRows(oksInput);render();');
assert.equal(run('pulseSnapshot.meetingAgents.available'),true);
assert.deepEqual(JSON.parse(run('JSON.stringify(filterOptions("oks"))')),[['yes','Да'],['no','Нет'],['empty','Не заполнено']]);
assert.deepEqual(JSON.parse(run('JSON.stringify([...filterDealCounts("oks")])')),[['yes',1],['no',1],['empty',1]]);
for(const [state,id] of [['yes','801'],['no','802'],['empty','803']]){
  run('segmentFilters.oks=new Set(['+JSON.stringify(state)+']);applySegmentFilters();');
  assert.deepEqual(JSON.parse(run('JSON.stringify(filteredStatRows().filter(isPaidRow).map(r=>r[COL.id]))')),[id]);
  assert.equal(element('m-meet1').textContent,1);
  assert.equal(element('m-conv1').textContent,'-');
}
run('segmentFilters.oks.add("yes");segmentFilters.agents.add("20");applySegmentFilters();');
assert.equal(run('filteredStatRows().filter(isPaidRow).length'),0);
run('resetSegmentFilters();');
assert.equal(run('filteredStatRows().filter(isPaidRow).length'),4);
ctx.missingOks=JSON.parse(JSON.stringify(ctx.oksInput));ctx.missingOks[2][32]='';
run('allRows=adaptPulseRows(missingOks);render();');
assert.equal(run('filterOptions("oks").length'),0);
assert.equal(run('filteredStatRows().filter(isPaidRow).length'),4);
run('allRows=adaptPulseRows(agentInput);render();');
assert.equal(run('filterOptions("oks").length'),0);
console.log('Deal OKS: all three states, independent matching, intact meetings, and backward-compatible feed');
// Branch focus adds a disjoint BFL/other split, with the same contract totals.
const groupRows=withMeta([detailed(701,{}),detailed(702,{service:'Реструктуризация'}),detailed(703,{service_group:'Внесудебное банкротство'}),detailed(704,{service_group:'Прочие услуги'})]);ctx.groupRows=groupRows;
const groupBranch=JSON.parse(run('JSON.stringify(branchSummary(adaptPulseRows(groupRows),[])[0])'));
assert.equal(groupBranch.deals,4);assert.equal(groupBranch.bfl,2);assert.equal(groupBranch.other,2);
assert.equal(groupBranch.bfl+groupBranch.other,groupBranch.deals);
// Check groups partition contracts, including restructuring and embedded products.
ctx.checkInput=withMeta([
 detailed(711,{amount:200000},{products:['Банкротство','ВКИ']}),
 detailed(712,{amount:300000,service:'Реструктуризация'}),
 detailed(713,{amount:60000,service_group:'Внесудебное банкротство'}),
 detailed(714,{amount:40000,service_group:'Прочие услуги'}),
 detailed(715,{amount:900000,manager:'Второй Сотрудник',manager_id:'2'})
]);
run('allRows=adaptPulseRows(checkInput);activeMop=null;render();');
const checks=JSON.parse(run('JSON.stringify(managerCheckSummary(allRows.filter(isPaidRow)))'));
assert.deepEqual(checks,{all:{count:5,sum:1500000,average:300000},bfl:{count:3,sum:1400000,average:1400000/3},other:{count:2,sum:100000,average:50000}});
assert.equal(checks.bfl.count+checks.other.count,checks.all.count);
assert.equal(checks.bfl.sum+checks.other.sum,checks.all.sum);
const checkMarkup=element('rtbody').children.filter(r=>r.dataset.name==='Тестовый Сотрудник').at(-1).innerHTML;
assert.match(checkMarkup,/data-check="all"[^>]*>150<\/span>/);
assert.match(checkMarkup,/data-check="bfl"[^>]*>250<\/span>/);
assert.match(checkMarkup,/data-check="other"[^>]*>50<\/span>/);
assert.match(element('rtbody').children.filter(r=>r.className==='total-row').at(-1).innerHTML,/data-check="all"[^>]*>300<\/span>/,'Total is weighted by contracts, not an average of manager checks');
assert.deepEqual(JSON.parse(run('JSON.stringify(managerCheckSummary([]))')),{all:{count:0,sum:0,average:null},bfl:{count:0,sum:0,average:null},other:{count:0,sum:0,average:null}});
assert.equal((run('managerCheckCell([])').match(/>-<\/span>/g)||[]).length,2);
run('segmentFilters.groups.add("БФЛ");render();');
assert.doesNotMatch(element('rtbody').children.filter(r=>r.className==='total-row').at(-1).innerHTML,/data-check="other"/,'No other contracts: hide the extra label');
run('segmentFilters.groups.clear();');
console.log('Manager average checks: total/BFL/other, restructuring, embedded products, weighted totals, empty groups and selected filters passed');
// Chips and the explanatory note occupy the header, not a new row under it.
const header=html.match(/<header class="hdr cockpit-header">([\s\S]*?)<\/header>/)[1];
for(const id of ['selected-filter-chips','segment-note']){assert.ok(header.includes('id="'+id+'"'));assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);}
// Calculations still accept a legacy multi-year range and preserve its gaps.
ctx.multiInput=withMeta([row('deal',801,{date:'2021-02-03',amount:100}),row('deal',802,{date:'2024-02-29',amount:200}),row('deal',803,{date:'2026-02-03',amount:300}),row('meeting',901,{date:'2026-02-03'})]);
const legacyYears='activeYears=new Set([2021,2024]);activeYear=2024;activeMonths.clear();activeDay=null;dailyGrain="month";';
run('allRows=adaptPulseRows(multiInput);'+legacyYears+'render();');
assert.deepEqual(Array.from(run('periodYears()')),[2021,2024]);assert.equal(element('m-deals').textContent,2);
assert.equal(run('dailyGrain'),'month');assert.equal(run('myChartDaily.data.labels.length'),12);
assert.equal(run('myChartDaily.data.datasets.filter(d=>d.type==="bar").flatMap(d=>d.data).reduce((a,b)=>a+(b||0),0)'),1,'Rolling window ends in the latest selected year');
assert.equal(run('periodMonths().length'),24);assert.equal(element('m-fot').textContent,'-');assert.equal(element('m-conv1').textContent,'-');
run('selectAllYears();');assert.equal(element('m-deals').textContent,3);assert.equal(element('period-desc').textContent,'Все годы');
run(legacyYears+'activeMonths=new Set([2]);render();');
assert.equal(run('singlePeriodMonth()'),false);assert.equal(element('m-deals').textContent,2);assert.equal(run('myChartDaily.data.labels.length'),12);
run('selectWholeYear(2024);');assert.deepEqual(Array.from(run('periodYears()')),[2024]);assert.equal(element('m-deals').textContent,1);
run('activeYears.clear();dailyGrain="day";activeYear=2026;activeMonths=new Set([10]);allRows=adaptPulseRows(paymentInput);');
run('openZpModal("Тестовый Сотрудник",100000,[],{conv1:50,conv24:60},{deals:4,sum:670000,meetings:5},allRows.filter(isPaidRow));');
assert.match(element('zp-deals-tbody').innerHTML,/>100[\s\u00a0]000 ₽<\/strong> · 40%/);
assert.match(element('zp-deals-tbody').innerHTML,/Возвраты:/);assert.match(element('zp-payment-note').textContent,/за всё время/);
assert.match(html,/class="zp-card modal-frame"/);
console.log('Agent channel modes, unknown meetings, unchanged totals, BFL branches, header chips, multiple years and payroll payments passed');

(async()=>{
  assert.ok(intervals.some(v=>v.ms===300000),'Public source is checked every five minutes');
  const makeCsv=rows=>[headers,...rows].map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\n');
  const initial=withMeta([row('deal',1),row('deal',2,{manager:'Второй Сотрудник',manager_id:'2'})]);
  ctx.input=initial;
  run('allRows=adaptPulseRows(input);allMops=["Тестовый Сотрудник","Второй Сотрудник"];periodMops=[...allMops];selectedMops=new Set(["Тестовый Сотрудник"]);activeMop="Тестовый Сотрудник";activeYear=2026;activeMonths=new Set([10]);chartYears=new Set([2025,2026]);');
  document.querySelector=()=>null;
  let calls=0,photoIndexCalls=0;
  ctx.window.PulseAccess={ready:true,admin:true,mode:'google',version:1,checkToken:()=>true,hasUpdate:async()=>{calls++;return false;}};
  await run('checkForSourceUpdate()');
  assert.equal(calls,1,'Unchanged metadata does not download all records');
  const fresh=initial.map(r=>{r=[...r];r[16]='27.11.2026 18:00:00 (UTC+3)';return r;});
  ctx.window.PulseAccess.hasUpdate=async()=>{calls++;return true;};
  ctx.window.PulseAccess.readSnapshot=async()=>{calls++;return {rows:fresh};};
  ctx.fetch=async url=>{assert.equal(url,'assets/staff-photos/index.json');photoIndexCalls++;return {ok:false};};
  await run('checkForSourceUpdate()');
  assert.equal(calls,3,'Changed metadata fetches one complete snapshot');
  assert.equal(photoIndexCalls,1,'The separate photo index is refreshed without affecting the CRM snapshot');
  assert.equal(run('pulseSnapshot.stamp'),'27.11.2026 18:00:00 (UTC+3)');
  assert.deepEqual(Array.from(run('selectedMops')),['Тестовый Сотрудник']);
  assert.equal(run('activeMop'),'Тестовый Сотрудник');
  assert.deepEqual(Array.from(run('activeMonths')),[10]);
  assert.deepEqual(Array.from(run('chartYears')),[2025,2026]);
  const count=run('allRows.length');
  ctx.window.PulseAccess.hasUpdate=async()=>{throw Error('offline');};
  await run('checkForSourceUpdate()');
  assert.equal(run('allRows.length'),count,'A failed check preserves the previous data');
  assert.match(element('stxt').textContent,/прежний срез/);
  document.querySelector=()=>new Element();
  console.log('Automatic source check: metadata only, refreshed snapshot, preserved selections and safe offline state passed');
  // The server snapshot is authoritative, including removal of cached months.
  run('allRows=[];receiveSharedSettings({planDefault:{total:110},planMonths:{"2026-11":{total:110}},productPlans:productPlansForFirebase({"2026-11":{"ВКИ":12}}),updatedAt:1});');
  assert.equal(run('settings.productPlans["2026-11"]["ВКИ"]'),12);
  run('receiveSharedSettings({planMonths:{}});');assert.equal(run('Object.keys(settings.productPlans).length'),0);
  assert.equal(run('Object.keys(settings.planMonths).length'),0,'Deleted server settings do not revive from browser cache');
  const accessCode=fs.readFileSync('pulse-access.js','utf8');
  assert.doesNotMatch(accessCode,/privateRef|firebase\.database/);
  assert.doesNotMatch(html,/docs\.google\.com\/spreadsheets/,'Protected reader has no public CSV fallback');
  console.log('Legacy sheet settings remain authoritative. New writes are exercised in test_plan_store.js.');
})().catch(error=>{console.error(error);process.exitCode=1;});
