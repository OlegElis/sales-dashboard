const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const html=fs.readFileSync('dashboard.html','utf8');
const feed=JSON.parse(fs.readFileSync(process.env.PULSE_FEED||'out/legacy-pulse-feed.json','utf8'));
const original=execFileSync('git',['show','0105f2b:dashboard.html'],{encoding:'utf8'});
function dashboard(source,date='2026-11-28T10:00:00+07:00'){
  class Element{
    constructor(){this.style={};this.dataset={};this.children=[];this.value='';this.textContent='';this.attrs={};this.classList={add(){},remove(){},toggle(){},contains(){return false;}};}
    set innerHTML(value){this._html=value;this.children=[];}get innerHTML(){return this._html||'';}
    appendChild(el){this.children.push(el);return el;}append(...els){els.forEach(el=>this.appendChild(el));}
    replaceChildren(...els){this.children=[];this.append(...els);}showModal(){this.open=true;}close(){this.open=false;}
    addEventListener(){}setAttribute(key,value){this.attrs[key]=value;}getAttribute(key){return this.attrs[key]??null;}removeAttribute(key){delete this.attrs[key];}
    querySelector(){return new Element();}querySelectorAll(){return [];}getContext(){return {};}
    getBoundingClientRect(){return {width:1440,height:900,top:0,bottom:900};}
  }
  const nodes=new Map(),element=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
  const document={getElementById:element,createElement:()=>new Element(),querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},body:new Element()};
  class FixedDate extends Date{constructor(...args){super(...(args.length?args:[Date.parse(date)]));}static now(){return Date.parse(date);}}
  const ctx={document,window:{addEventListener(){},devicePixelRatio:1},Date:FixedDate,localStorage:{getItem(){return null;},setItem(){}},setTimeout(){},setInterval(){},requestAnimationFrame(){},console,
    Chart:function(el,config){this.config=config;this.data=config.data;this.destroy=()=>{};this.update=()=>{};this.resize=()=>{};},input:feed.rows.map(r=>r.map(String)),capture:{}};
  vm.createContext(ctx);const run=code=>vm.runInContext(code,ctx),json=code=>JSON.parse(run('JSON.stringify('+code+')'));
  const scripts=[...source.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]);scripts.forEach(s=>new vm.Script(s));
  run(scripts.find(s=>s.includes('const SHEET_ID')));
  let main=scripts.find(s=>s.includes('function renderDynVolume')).replace(/\ninit\(\);\s*$/,'');
  main=main.replace('  // Топ-метрики',`  capture={totalDeals,totalSum,totalZP,totalMeetings,totalSameDayDeals,totalAvg,meetingCoverage,
    plan:{...PLAN,total:PLAN_TOTAL},channels:{meetDir,dealDir,sdDir},managers:mopResults.map(({name,d,conv,zp,bd})=>({name,d,conv,zp,bd}))};
  // Топ-метрики`);
  run(main);run('allRows=adaptPulseRows(input);allMops=[...new Set(allRows.filter(isStatRow).map(r=>r[COL.responsible]))];');
  return {run,json,element,nodes};
}
const current=dashboard(html),before=dashboard(original),{run,json,element}=current;
const reset='Object.values(segmentFilters).forEach(s=>s.clear());activeYears.clear();activeYear=2026;activeMonths=new Set([11]);activeDay=null;activeMop=null;selectedMops=new Set(allMops);';
run(reset+'render();');
assert.equal(json('unitCardContext().months.map(p=>p.key)')[0],'2026-10','A current month defaults to its preceding closed month');
const october=json('unitCardContext()');
assert.deepEqual(october.reference.map(p=>p.key),['2026-07','2026-08','2026-09']);
const keys=['cpo','cpoBfl','cpmt','cpoFot','cpoFotBfl','cpmtFot'];
assert.deepEqual(keys.map(k=>Math.round(october.total[k])),[53500,88481,17211,24400,40353,3726]);
assert.deepEqual(keys.map(k=>Math.round((october.total[k]/(october.reference.reduce((s,p)=>s+p[k],0)/3)-1)*100)),[-18,11,-8,-14,17,-6]);
assert.deepEqual([october.total.n,october.total.bfl,october.total.conducted],[129,78,401]);
assert.equal(october.total.costs.cpo,690149663,'Stored sums are kopecks');
assert.equal(october.history.length,12);assert.equal(october.history[0].key,'2025-11');
assert.equal(october.history.at(-1).key,'2026-10');
const otherNumbers=json('capture');run('setUnitPreview(true);');
assert.deepEqual(json('capture'),otherNumbers,'Cost toggle does not rerender other metrics');
const november=json('unitCardContext()'),estimate=json('unitMonthEstimate(unitCardContext().months[0])');
assert.equal(november.months[0].key,'2026-11');
assert.deepEqual(estimate.counts,{cpo:111,cpoBfl:97,cpmt:358});
assert.equal(Math.round(estimate.values.cpo),57375);
assert.equal(Math.round(estimate.values.cpoBfl),65656);assert.equal(Math.round(estimate.values.cpmt),17790);
assert.equal(Math.round(november.total.costs.cpoFot/100/estimate.reference.fot*100),33);
assert.match(element('unit-cost-summary').innerHTML,/33% от среднего/);
assert.match(element('unit-cost-summary').innerHTML,/стоимость может быть занижена/);
assert.match(element('unit-cost-summary').innerHTML,/stroke-dasharray="3 2"/);
assert.match(element('unit-cost-summary').innerHTML,/r="2.5" fill="white"/);
assert.equal((element('unit-cost-summary').innerHTML.match(/class="unit-estimate"/g)||[]).length,3);
assert.doesNotMatch(element('unit-cost-summary').innerHTML,/Реклама: \d+%/,'Advertising above 80% is not flagged');
assert.ok(Math.abs(run('unitChange(102,100)')-2)<1e-10);assert.equal(run('unitChange(0,0)'),null);
assert.equal(run('unitMean([{partial:false,cpo:0},{partial:false,cpo:null}],p=>p.cpo)'),null);
assert.equal(run('unitMean([{partial:false,cpo:0},{partial:false,cpo:0}],p=>p.cpo)'),0);
assert.equal(run('unitMean([{partial:true,cpo:20}],p=>p.cpo)'),null);
assert.equal(run('monthPace(100,27,30).total'),111);
assert.equal(run('monthPace(0,0,30).total'),0);
run('const goodFinance=JSON.stringify(pulseSnapshot.finance);delete pulseSnapshot.finance.months["2026-09"];');
assert.equal(run('unitMonthEstimate(unitCardContext().months[0])'),null,'Missing history prevents an estimate');
run('pulseSnapshot.finance=JSON.parse(goodFinance);pulseSnapshot.finance.months["2026-11"].cpo=100000000;renderUnitCosts();');
assert.match(element('unit-cost-summary').innerHTML,/Реклама: \d+%/);
run('pulseSnapshot.finance=JSON.parse(goodFinance);activeMonths=new Set([10]);render();');
assert.equal(run('unitCardContext().switchable'),false);assert.equal(run('unitCardContext().months[0].key'),'2026-10');
run('activeMonths=new Set([9,10]);render();');
assert.deepEqual(json('unitCardContext().reference.map(p=>p.key)'),['2026-07','2026-08']);
assert.deepEqual(json('unitCardContext().total'),json('unitCombine(selectedCostMonths())'));
run('activeMonths.clear();render();');
assert.equal(run('unitCardContext().count'),11);assert.deepEqual(json('unitCardContext().total'),json('unitCombine(selectedCostMonths())'));
run('activeMonths=new Set([11]);activeDay=10;render();');
assert.match(run('unitCardContext().total.reason'),/не за отдельные дни/);
for(const filter of ['activeMop=allMops[0];','segmentFilters.products.add("ВКИ");','segmentFilters.managers.add("1774");']){
  run(reset+filter+'render();');assert.equal(run('unitCardContext().total.cpo'),null);assert.match(run('unitCardContext().total.reason'),/Снимите фильтры/);
}
// Compare the unchanged business results and original chart points to the redesign baseline.
const scenarios=[['november',reset],['october',reset+'activeMonths=new Set([10]);'],['two-months',reset+'activeMonths=new Set([9,10]);'],['year',reset+'activeMonths.clear();'],['manager',reset+'activeMop=allMops[0];'],['product',reset+'segmentFilters.products.add("ВКИ");']];
for(const [name,setup] of scenarios){
  const old=dashboard(original),fresh=dashboard(html);
  for(const app of [old,fresh])app.run(setup+'render();');
  assert.deepEqual(fresh.json('capture'),old.json('capture'),name+' unchanged calculations and payroll breakdown');
  for(const chart of ['myChart','myChartDaily'])assert.deepEqual(fresh.json(chart+'.data'),old.json(chart+'.data'),name+' '+chart+' original points unchanged');
  for(const [id,node] of old.nodes)if(/^(m-|pp-|pn-|cd-|daily-title|period-desc|forecast-caption)/.test(id)){
    assert.equal(fresh.element(id).textContent,node.textContent,name+' '+id);assert.equal(fresh.element(id).innerHTML,node.innerHTML,name+' '+id+' markup');
  }
}
console.log('Cost card: October controls, November 111/57375, strict previous months, 12-point trends, unknown/zero/refunded inputs, multi-month/year/day and filter blocking passed');
console.log('All other business values, payroll components, top metrics and original chart points match 0105f2b in six scenarios');
run(reset+'activeMonths=new Set([10]);render();');
const pieces=json('unitCostParts(unitCardContext().total)');
assert.deepEqual(pieces.map(p=>[Math.round(p.value),Math.round(p.ads),Math.round(p.fot)]),[[53500,29100,24400],[88481,48127,40353],[17211,9361,7849]]);
pieces.forEach(p=>assert.ok(Math.abs(p.ads+p.fot-p.value)<1e-8));
const composition=run('unitComposition(unitCardContext().months)');
assert.match(composition,/401/);assert.match(composition,/129 сделок/);assert.match(composition,/78 БФЛ/);
assert.match(composition,/ФОТ \+ контроль качества/);assert.match(composition,/КО2/);
const scaleWidths=[...composition.matchAll(/style="width:([\d.]+)%"/g)].map(m=>Number(m[1]));
assert.ok(Math.abs((scaleWidths[4]+scaleWidths[5])/(scaleWidths[0]+scaleWidths[1])-129/401)<1e-10,'CPMT and CPO share a ruble scale');
const previousDetails=before.run('unitDetails(unitMonths(["2026-10"],{segmented:false}))');
assert.equal(run('unitDetails(unitMonths(["2026-10"],{segmented:false}))').replace(/^<section class="unit-composition">[\s\S]*?<\/section>/,''),previousDetails,'Existing method text and month table stay unchanged');
run('activeMonths=new Set([11]);render();setUnitPreview(true);');
assert.match(run('unitComposition(unitCardContext().months)'),/33[\s\u00a0]929 ₽, \+17% к Октябрь 2026/);
console.log('Cost details: exact advertising/FOT components, original methodology, common scale, 1-ruble rounding and November comparison passed');
// Ranking uses the existing salary breakdown, collections and contract sums.
run(reset+'render();');
const expectedManagers=[
 ['Варламова',24,10,59,197,237,78,22,53,165499,[28000,112000,18480,7019],397],
 ['Панова',22,10,61,234,259,73,26,45,172700,[33600,102000,17500,19600],961],
 ['Черных',17,4,47,243,243,null,27,75,175000,[28000,77000,42000,28000],270],
 ['Лаврик',17,10,46,223,247,41,34,61,154308,[29867,77000,36540,10901],273],
 ['Тунякина',11,4,59,269,269,null,21,52,145727,[28000,49500,15960,52267],160],
 ['Лисечко',9,4,40,204,245,61,13,48,79084,[28000,40500,2520,8064],130]
];
const managers=json('capture.managers.map(r=>({...r,checks:managerCheckSummary(r.d.rows),parts:salaryParts(r.bd),collected:collectionTotal([r.name])}))');
for(const [name,deals,sameDay,meetings,all,bfl,other,conv1,conv24,zp,parts,collected] of expectedManagers){
 const m=managers.find(r=>r.name.startsWith(name));assert.ok(m,name);
 assert.deepEqual([m.d.deals,m.d.sameDayDeals,m.d.meetings,m.conv.conv1,m.conv.conv24],[deals,sameDay,meetings,conv1,conv24],name+' counts/conversion');
 assert.deepEqual(['all','bfl','other'].map(k=>m.checks[k].average===null?null:Math.round(m.checks[k].average/1000)),[all,bfl,other],name+' average checks');
 assert.ok(Math.abs(m.zp-zp)<=2,name+' salary');
 m.parts.forEach((p,i)=>assert.ok(Math.abs(p.amount-parts[i])<=2,name+' '+p.label));
 assert.equal(m.parts.reduce((sum,p)=>sum+p.amount,0),m.zp,name+' exact bar composition');
 assert.equal(Math.round(m.collected.value/1000),collected,name+' collections');
 const row=element('rtbody').children.find(r=>r.dataset.name===m.name);
 assert.equal((row.innerHTML.match(/<td[ >]/g)||[]).length,8);assert.match(row.innerHTML,/class="salary-number"/);
 assert.equal((row.innerHTML.match(/<i class="salary-/g)||[]).length,4);assert.match(row.innerHTML,/Сборы сотрудника, в том числе по старым договорам/);
 if(other===null)assert.doesNotMatch(row.innerHTML,/data-check="other"/);
}
assert.deepEqual(json('[capture.totalDeals,capture.totalSameDayDeals,capture.totalMeetings,capture.totalZP]'),[100,42,322,892318]);
const table=element('rtbody').children;
assert.ok(table.findIndex(r=>r.className==='zero-toggle')>table.findIndex(r=>r.className==='total-row'));
assert.match(table.find(r=>r.className==='total-row').innerHTML,/⚡42 · 42%/);
assert.equal(run('rankingSalary(null,[],100)'),'-');
assert.doesNotMatch(run('rankingSalary(0,[{label:"Ср. чек",amount:-100}],100)'),/<i class="salary-/,'Negative or clamped salary is not a misleading positive stack');
assert.equal(run('rankingMeter(5,null,20,"pg")'),'');
assert.match(run('rankingMeter(16,16,24,"pg","deals")'),/66\.666/);
assert.equal(run('conversionClass(16,16,12)'), 'pg');assert.equal(run('conversionClass(12,16,12)'), 'pa');assert.equal(run('conversionClass(11,16,12)'), 'pr');
const selected=table.find(r=>r.dataset.name?.startsWith('Варламова'));
selected.onclick({target:{closest:q=>q==='[data-isolate]'?{}:null}});
assert.equal(run('activeMop'),selected.dataset.name,'Name isolates, without opening the payroll');
run('activeMop=null;render();globalThis.openedSalary=null;openZpModal=(...args)=>{globalThis.openedSalary=args;};');
element('rtbody').children.find(r=>r.dataset.name===selected.dataset.name).onclick({target:{closest:()=>null}});
assert.equal(json('openedSalary[1]'),165499);assert.deepEqual(json('openedSalary[2]'),managers.find(r=>r.name===selected.dataset.name).bd);
for(const setup of ['activeMonths=new Set([9,10]);','activeMonths.clear();','segmentFilters.products.add("ВКИ");']){
 run(reset+setup+'render();');
 for(const row of element('rtbody').children.filter(r=>r.dataset.name))assert.doesNotMatch(row.innerHTML,/class="salary-track"/);
}
console.log('Ranking: six manager controls, total 892318, exact payroll stacks, name/row actions, thresholds, zero managers and segmented/multi-period states passed');
