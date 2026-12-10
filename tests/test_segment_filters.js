'use strict';
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const {isDeepStrictEqual} = require('node:util');
const {dashboard} = require('./dashboard_fixture');
const store = require('../pulse-plan-store');
const sheets = require('../pulse-sheets');

const cut = '2026-11-28T21:00:00+07:00';
const html = fs.readFileSync('dashboard.html','utf8');
const old = name => execFileSync('git',['show','0b4c9d3:'+name],{encoding:'utf8'});
const current = dashboard(html,cut);
const reference = dashboard(old('dashboard.html'),cut,{asset:old});
const {run,json,element} = current;
const controls = JSON.parse(fs.readFileSync('out/motivation-20261130/controls.json','utf8'));
const config = {...sheets.parseSettings(controls.settings),plansGrid:store.records(controls.sales),salaryGrid:store.records(controls.salary)};
for(const app of [current,reference])app.run('receiveSharedSettings('+JSON.stringify(config)+')');

const november = 'activeYear=2026;activeYears.clear();activeMonths=new Set([11]);activeDay=null;';
function renderScope(app,filters={},range=november){
  app.run('Object.values(segmentFilters).forEach(values=>values.clear());activeMop=null;periodMops=[];selectedMops=new Set(allMops);'+range+
    'for(const [key,values] of Object.entries('+JSON.stringify(filters)+'))segmentFilters[key]=new Set(values);render()');
}
renderScope(reference);
assert.equal(reference.run('capture.totalDeals'),106);
const [manager,secondManager] = reference.json(`(()=>{
  const counts=new Map();
  for(const entry of capture.managers)for(const row of entry.d.rows){
    if(row._source==='OFB')counts.set(row._managerId,(counts.get(row._managerId)||0)+1);
  }
  return [...counts].sort((a,b)=>b[1]-a[1]).map(([id])=>id);
})()`);
const vki = reference.run('filterOptions("products").find(([id])=>productPlanName(id)==="ВКИ")?.[0]');
const agents = reference.json('filterOptions("agents").map(([id])=>id).filter(Boolean)');
assert.ok(manager&&secondManager&&vki&&agents.length);

const business = `({capture,scoreboardState,dealsAdjusted,dealsForecast,costs:unitCombine(selectedCostMonths()),
  history:myChart.data,daily:myChartDaily.data,dailyPoints:buildDailyModel().points,
  ranking:document.getElementById('rtbody').children.map(row=>row.innerHTML),
  pulse:heartbeatModel(),terminationTile:document.getElementById('terminated-sales').textContent})`;
const scenarios = [
  ['Один менеджер',{managers:[manager]}],['БФЛ',{groups:['БФЛ']}],['ВКИ',{products:[vki]}],
  ['С агентом',{agents}],['Два менеджера и источник',{managers:[manager,secondManager],sources:['OFB']}]
];
for(const [label,filters] of scenarios){
  for(const app of [current,reference])renderScope(app,filters);
  const before=reference.json(business),after=json(business);
  assert.equal(after.pulse.grain,'day');
  before.pulse.grain='day';
  const changes=Object.keys(before).filter(key=>!isDeepStrictEqual(before[key],after[key]));
  assert.deepEqual(changes,[],label+' matches the previous report');
  assert.ok(after.capture.totalDeals>0&&after.capture.totalDeals<106);
  console.log(label,JSON.stringify({deals:after.capture.totalDeals,sumRUB:after.capture.totalSum,payrollDifferenceRUB:0}));
}

const menu=element('filter-panel'),host=element('segment-filters'),input=element('filter-value-search');
const list=element('filter-value-list');
const sort=element('filter-value-sort');
sort.id='filter-value-sort';
const sortBy=value=>{sort.value=value;host.onchange({target:sort});};
const open=()=>{menu.open=true;menu.listeners.toggle[0]({currentTarget:menu});};
const click=dataset=>host.onclick({target:{closest:()=>({dataset})}});
const section=key=>click({filterSection:key});
const choice=id=>list.children.find(row=>row.children[0].value===id);
const count=row=>Number(row.children[2].textContent.replace(/\s/g,''));
function checkValue(id,checked){
  const target=choice(id).children[0];
  target.checked=checked;
  host.onchange({target});
}
renderScope(current);
open();
assert.equal(element('filter-empty-selection').hidden,false);
assert.equal(element('filter-reset-all').disabled,true);
assert.equal(element('filter-quick-reset').hidden,true);
const sections=()=>element('filter-sections').innerHTML;
assert.deepEqual([...sections().matchAll(/data-filter-section="([a-z]+)"/g)].map(match=>match[1]),
  ['managers','groups','services','products','sources','agents','oks','branches','types']);
assert.match(sections(),/data-filter-section="managers" aria-pressed="true"/);
assert.equal(input.placeholder,'Найти в «менеджерах»');
const otherManagerCount=count(choice(secondManager));
const dealsOrder=list.children.map(count);
assert.deepEqual(dealsOrder,[...dealsOrder].sort((a,b)=>b-a),'Default order uses numeric counts');
const order=list.children.map(row=>count(row)>0);
assert.deepEqual(order,[...order].sort((a,b)=>Number(b)-Number(a)),'Zero counts follow positive counts');
const zero=list.children.find(row=>count(row)===0);
assert.match(zero.className,/filter-option-zero/);
assert.equal(!!zero.children[0].disabled,false);
checkValue(zero.children[0].value,true);
assert.equal(run('capture.totalDeals'),0);
checkValue(zero.children[0].value,false);
checkValue(manager,true);
assert.equal(menu.open,true);
assert.equal(count(choice(secondManager)),otherManagerCount,'The manager section ignores its own selection');
assert.equal(element('filters-label').textContent,'Фильтры (1)');
assert.match(sections(),/data-filter-section="managers"[^>]+><span>Менеджеры<\/span><span class="filter-section-count">1/);
assert.match(element('selected-filter-chips').innerHTML,/data-chip-key="managers"[^>]+><span class="filter-chip-label">Менеджеры: /);
const byDeals=list.children.map(row=>row.children[0].value);
sortBy('name');
const alphabetical=list.children.map(row=>({label:row.children[1].textContent,hasDeals:count(row)>0}));
assert.deepEqual(alphabetical.map(row=>row.hasDeals),order);
for(const hasDeals of [true,false]){
  const labels=alphabetical.filter(row=>row.hasDeals===hasDeals).map(row=>row.label);
  assert.deepEqual(labels,[...labels].sort((a,b)=>a.localeCompare(b,'ru')));
}
assert.equal(choice(manager).children[0].checked,true,'Sorting preserves the active selection');
assert.equal(element('filters-label').textContent,'Фильтры (1)');
assert.equal(menu.open,true);
sortBy('count');
assert.deepEqual(list.children.map(row=>row.children[0].value),byDeals);

section('groups');
checkValue('БФЛ',true);
const combined={managers:[manager],groups:['БФЛ']};
assert.equal(element('filters-label').textContent,'Фильтры (2)');
const compareSections=['managers','groups','services','products','sources','agents','branches','types'];
for(const key of compareSections){
  section(key);
  const positive=list.children.find(row=>count(row)>0);
  assert.ok(positive,key+' has a qualifying choice');
  const samples=[positive,list.children.find(row=>count(row)===0)].filter(Boolean);
  for(const row of samples){
    const id=row.children[0].value;
    renderScope(reference,{...combined,[key]:[id]});
    assert.equal(count(row),reference.run('capture.totalDeals'),key+' counts the same scope as replacing only this section');
  }
}

section('managers');
const label=choice(manager).children[1].textContent;
const items=list.children;
input.id='filter-value-search';input.value=label.toLocaleUpperCase('ru');
host.oninput({target:input});
assert.equal(list.children,items,'Search only changes visibility of the existing choices');
assert.ok(!choice(manager).hidden&&list.children.some(row=>row.hidden));
sortBy('name');
assert.equal(input.value,label.toLocaleUpperCase('ru'),'Sorting preserves the search');
assert.ok(!choice(manager).hidden&&list.children.some(row=>row.hidden));
input.value='нет такого менеджера';host.oninput({target:input});
assert.equal(element('filter-no-matches').hidden,false);
assert.ok(list.children.every(row=>row.hidden));
menu.open=false;open();
assert.equal(input.value,'');
assert.equal(sort.value,'name','Reopening preserves the sort');
assert.match(sections(),/data-filter-section="managers" aria-pressed="true"/);
section('groups');menu.open=false;open();
assert.match(sections(),/data-filter-section="groups" aria-pressed="true"/,'Reopening restores the last section');
run('clearFilterSection()');
assert.deepEqual(json('[...segmentFilters.groups]'),[]);
assert.equal(element('filters-label').textContent,'Фильтры (1)');
assert.equal(menu.open,true);
click({chipKey:'managers',chipValue:manager});
assert.equal(element('filter-empty-selection').hidden,false);
assert.equal(element('filter-quick-reset').hidden,true);
checkValue('БФЛ',true);
run('resetSegmentFilters()');
assert.equal(menu.open,true);
assert.equal(element('filters-label').textContent,'Фильтры (0)');
checkValue('БФЛ',true);
menu.open=false;run('resetSegmentFilters()');
assert.equal(menu.open,false);
assert.equal(element('filter-quick-reset').hidden,true);

for(const range of [november+'activeDay=17;', november+'activeMonths=new Set([10,11]);',november+'activeMonths.clear();']){
  renderScope(current,{},range);
  renderScope(reference,{groups:['БФЛ']},range);
  assert.equal(run('filterDealCounts("groups").get("БФЛ")'),reference.run('capture.totalDeals'));
}
console.log('Segment filters: nine sections, independent option counts, day and year ranges, search, zero values, chips and all resets');
