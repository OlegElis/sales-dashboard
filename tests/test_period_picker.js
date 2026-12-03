'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {dashboard} = require('./dashboard_fixture');
const store = require('../pulse-plan-store');
const sheets = require('../pulse-sheets');

const html = fs.readFileSync('dashboard.html','utf8');
const previous = name => execFileSync('git',['show','4ac4459:'+name],{encoding:'utf8'});
const cut = '2026-11-28T21:00:00+07:00';
const controls = JSON.parse(fs.readFileSync('out/motivation-20261130/controls.json','utf8'));
const config = {...sheets.parseSettings(controls.settings),plansGrid:store.records(controls.sales),salaryGrid:store.records(controls.salary)};
const setup = 'receiveSharedSettings('+JSON.stringify(config)+');periodMops=[];selectedMops=new Set(allMops);';
const app = dashboard(html,cut);
const {run,json,element} = app;
const selected = () => json('({period:currentReportPeriod(),months:[...activeMonths],day:activeDay})');
const choices = () => element('period-options').children;
const open = (target=app) => target.run('document.getElementById("month-picker").open=true;openPeriodPicker()');
const close = () => run('document.getElementById("month-picker").open=false');
const tab = name => run('browsePeriodTab('+JSON.stringify(name)+')');

assert.doesNotMatch(html.match(/<nav class="cockpit-controls[^>]*>[\s\S]*?<\/nav>/)[0],/month-picker|period-desc/);
const trigger=html.match(/<summary class="month-nav-current" id="month-nav-open"[^>]*>[\s\S]*?<\/summary>/)?.[0];
assert.ok(trigger);
assert.doesNotMatch(trigger,/▾|month-nav-caret/);
assert.match(html,/id="whole-month"[^>]+aria-label="Весь месяц"/);
run(setup+'selectReportMonth(2026,11)');
open();
assert.equal(element('period-tab-month').getAttribute('aria-selected'),'true');
assert.equal(element('period-picker-year').textContent,2026);
assert.equal(element('period-year-next').disabled,true);
assert.equal(choices().length,12);
assert.equal(choices()[10].getAttribute('aria-pressed'),'true');
assert.equal(choices()[11].disabled,true);
choices()[11].onclick();
assert.equal(selected().period.value,11);
assert.equal(element('month-picker').open,true);
run('browsePeriodYear(-1)');
assert.equal(element('period-picker-year').textContent,2025);
assert.equal(choices()[11].disabled,false);
assert.equal(selected().period.year,2026);
close();open();
assert.equal(element('period-picker-year').textContent,2026);

tab('quarter');
assert.equal(choices().length,4);
assert.match(choices()[3].innerHTML,/окт-ноя · 235 сделок/);
choices()[3].onclick();
assert.deepEqual(selected(),{period:{unit:'quarter',year:2026,value:4},months:[10,11],day:null});
assert.equal(element('month-picker').open,true);
assert.equal(element('month-nav-next').disabled,true);
assert.equal(element('period-tab-quarter').getAttribute('aria-selected'),'true');
assert.equal(element('period-current').textContent,'4 квартал 2026 · 235 сделок');
assert.equal(choices()[3].getAttribute('aria-pressed'),'true');
run('segmentFilters.groups.add("БФЛ");render()');
assert.ok(run('scoreboardState.totalDeals')<235);
assert.match(choices()[3].innerHTML,new RegExp('окт-ноя · '+run('dealCountText(scoreboardState.totalDeals)')));
run('segmentFilters.groups.clear();render()');

tab('year');
assert.equal(element('period-year-picker').hidden,true);
assert.equal(choices().length,6);
assert.match(choices().at(-1).innerHTML,/1139 сделок · по ноябрь/);
choices().at(-1).onclick();
assert.equal(element('period-desc').textContent,'2026 год');
assert.equal(element('month-picker').open,true);
assert.equal(choices().at(-1).getAttribute('aria-pressed'),'true');
run('shiftReportPeriod(-1)');
assert.equal(element('period-desc').textContent,'2025 год');
run('shiftReportPeriod(1)');
assert.equal(element('period-desc').textContent,'2026 год');
open();run('segmentFilters.groups.add("БФЛ");selectAllYears()');
assert.equal(element('period-desc').textContent,'Все годы');
assert.equal(element('month-picker').open,true);
assert.equal(element('period-tab-year').getAttribute('aria-selected'),'true');
assert.equal(element('all-years').hidden,false);
assert.equal(element('all-years').getAttribute('aria-pressed'),'true');
assert.deepEqual(json('[...segmentFilters.groups]'),['БФЛ']);
assert.equal(element('filters-label').textContent,'Фильтры (1)');
assert.equal(element('month-nav-prev').disabled,true);
assert.equal(element('month-nav-next').disabled,true);
run('shiftReportPeriod(-1);shiftReportPeriod(1)');
assert.equal(selected().period.unit,'all');
assert.deepEqual(json('periodYears()'),[2021,2022,2023,2024,2025,2026]);
tab('month');
choices()[10].onclick();
assert.deepEqual(selected(),{period:{unit:'month',year:2026,value:11},months:[11],day:null});
assert.equal(element('month-picker').open,true);
assert.equal(choices()[10].getAttribute('aria-pressed'),'true');
assert.equal(run('scoreboardState.totalDeals'),93,'The chosen service group still filters the new period');
run('segmentFilters.groups.clear()');

run('selectReportMonth(2026,10);activeMonths=new Set([7,9]);render()');
assert.equal(element('month-nav-title').textContent,'Июл, Сен 2026');
const customQuarter=selected();
open();
assert.equal(element('period-tab-quarter').getAttribute('aria-selected'),'true');
assert.ok(choices().every(button=>button.getAttribute('aria-pressed')==='false'));
close();
assert.deepEqual(selected(),customQuarter,'Browsing a quarter preserves the selected months');
assert.equal(element('month-nav-prev').disabled,true);
assert.equal(element('month-nav-next').disabled,true);
run('activeYears=new Set([2021,2024]);activeMonths.clear();render()');
assert.equal(element('month-nav-title').textContent,'2021, 2024 годы');
assert.deepEqual(json('periodYears()'),[2021,2024]);

const october = dashboard(html,'2026-10-12T12:00:00+07:00');
october.run('applyReportPeriod({unit:"quarter",year:2026,value:4})');
assert.equal(october.run('singlePeriodMonth()'),true,'The data has exactly one month in the current quarter');
assert.equal(october.element('month-nav-title').textContent,'4 кв. 2026');
october.run('shiftReportPeriod(-1)');
assert.deepEqual(october.json('[...activeMonths]'),[7,8,9]);
october.run('shiftReportPeriod(1)');
assert.deepEqual(october.json('[...activeMonths]'),[10]);
const february = dashboard(html,'2026-02-10T12:00:00+07:00');
february.run('browsePeriodTab("quarter")');
assert.deepEqual(february.element('period-options').children.map(button=>button.disabled),[false,true,true,true]);
february.run('applyReportPeriod({unit:"quarter",year:2026,value:1});shiftReportPeriod(-1)');
assert.equal(february.element('month-nav-title').textContent,'4 кв. 2025');

function preset(app,name){
  const presets=app.element('period-presets').children;
  assert.equal(presets.length,6);
  const button=presets.find(button=>button.textContent===name);
  assert.ok(button,name);
  return button;
}
const quick = dashboard(html,cut);
const scaleGroups=['daily-grains','period-grains'].map(id=>{
  const buttons=['day','month','year'].map(grain=>{
    const button=quick.element('test-'+id+'-'+grain);
    button.dataset.grain=grain;
    return button;
  });
  quick.element(id).querySelectorAll=()=>buttons;
  return buttons;
});
quick.run(setup+'selectReportMonth(2026,11,17)');
open(quick);
assert.equal(preset(quick,'Этот месяц').getAttribute('aria-pressed'),'false');
for(const [name,label,months,tab,year] of [
  ['Этот месяц','Ноябрь 2026',[11],'month',2026],['Прошлый месяц','Октябрь 2026',[10],'month',2026],
  ['Этот квартал','4 кв. 2026',[10,11],'quarter',2026],['Прошлый квартал','3 кв. 2026',[7,8,9],'quarter',2026],
  ['Этот год','2026 год',[],'year',2026],['Прошлый год','2025 год',[],'year',2025],
]){
  preset(quick,name).onclick();
  assert.equal(quick.element('month-picker').open,true,name+' applies while the picker remains open');
  assert.equal(preset(quick,name).getAttribute('aria-pressed'),'true');
  assert.equal(quick.element('period-tab-'+tab).getAttribute('aria-selected'),'true');
  assert.equal(quick.element('period-picker-year').textContent,year);
  assert.equal(quick.element('period-desc').textContent,label);
  assert.deepEqual(quick.json('[...activeMonths]'),months);
  assert.equal(quick.run('activeDay'),null);
}
function checkScale(grain,hideDay){
  assert.equal(quick.run('buildDailyModel().grain'),grain);
  for(const buttons of scaleGroups){
    assert.equal(buttons[0].hidden,hideDay);
    assert.equal(buttons[0].disabled,hideDay);
    assert.equal(buttons.find(button=>button.getAttribute('aria-pressed')==='true').dataset.grain,grain);
  }
}
checkScale('month',true);
quick.run('setDailyGrain("year");selectAllYears()');checkScale('year',true);
quick.run('setDailyGrain("day")');checkScale('year',true);
const allYears=quick.json('periodYears()');
quick.run('setDailyGrain("month")');checkScale('month',true);
assert.deepEqual(quick.json('periodYears()'),allYears,'Changing the chart scale preserves the date filter');
quick.run('selectReportMonth(2026,11);setDailyGrain("day")');checkScale('day',false);
quick.run('selectWholeYear(2026);activeMonths=new Set([1,2,3,4,5,6,7,8,9,10,11,12]);render()');checkScale('month',true);

const january=dashboard(html,'2026-01-10T12:00:00+07:00');
open(january);
preset(january,'Прошлый месяц').onclick();
assert.equal(january.element('period-desc').textContent,'Декабрь 2025');
preset(january,'Прошлый квартал').onclick();
assert.equal(january.element('period-desc').textContent,'4 кв. 2025');
const firstYear=dashboard(html,'2021-01-10T12:00:00+07:00');
open(firstYear);
assert.equal(preset(firstYear,'Прошлый год').disabled,true);

const business = `({capture,scoreboardState,dealsAdjusted,dealsForecast,
  history:myChart.data,daily:myChartDaily.data,dailyPoints:buildDailyModel().points,
  ranking:document.getElementById('rtbody').children.map(row=>row.innerHTML),
  pulse:heartbeatModel().items.map(({key,value,terminated})=>({key,value,terminated})),
  terminationTile:document.getElementById('terminated-sales').textContent})`;
const yearMonths = Array.from({length:12},(_,i)=>i+1);
const scenarios = [
  {label:'Ноябрь 2026',years:[2026],months:[11],choose:'selectReportMonth(2026,11)'},
  {label:'4 кв. 2026',footer:'4 квартал 2026',years:[2026],months:[10,11],choose:'applyReportPeriod({unit:"quarter",year:2026,value:4})'},
  {label:'2026 год',years:[2026],months:[],choose:'selectWholeYear(2026)'},
  {label:'Все годы',years:[2021,2022,2023,2024,2025,2026],months:[],choose:'selectAllYears()'},
  {label:'Сен, Ноя 2026',years:[2026],months:[11,9],choose:'selectReportMonth(2026,11);activeMonths=new Set([11,9]);render()'},
];
for(const {label,footer=label,years,months,choose} of scenarios){
  const baseline = dashboard(previous('dashboard.html'),cut,{asset:previous});
  const current = dashboard(html,cut);
  const activeYears=years.length===1?[]:years;
  const oldRange='activeYear='+years.at(-1)+';activeYears=new Set('+JSON.stringify(activeYears)+');activeMonths=new Set('+JSON.stringify(months)+');activeDay=null;';
  // Compare identical chart scales. Whole-year periods now open on months by default.
  baseline.run(setup+oldRange+(years.length>1||!months.length?'dailyGrain="month";':'')+'render()');
  current.run(setup+choose);
  const actual = current.json(business);
  const expected=baseline.json(business);
  if(years.length>1)expected.pulse=years.map(year=>{
    const months=expected.pulse.filter(item=>item.key.startsWith(year+'-'));
    return {key:String(year),value:months.reduce((sum,item)=>sum+item.value,0),
      terminated:months.reduce((sum,item)=>sum+item.terminated,0)};
  });
  assert.deepEqual(actual,expected,label+' amounts, payroll, ranking, charts and terminations');
  const ordered=months.length?[...months].sort((a,b)=>a-b):yearMonths;
  const range=years.flatMap(y=>ordered.map(m=>({y,m})));
  assert.deepEqual(current.json('periodMonths()'),range,label+' computed months');
  const visibleLabel=['month-nav-title','month-nav-detail'].map(id=>current.element(id).textContent).filter(Boolean).join(' ');
  assert.equal(visibleLabel,label);
  assert.equal(current.element('period-desc').textContent,label);
  assert.equal(Number(current.element('board-deals').textContent),actual.capture.totalDeals);
  current.run('openPeriodPicker()');
  assert.equal(current.element('period-current').textContent,footer+' · '+current.run('dealCountText(scoreboardState.totalDeals)'));
  assert.deepEqual(current.json('periodMonths()'),range,label+' remains selected after opening the picker');
  console.log(label,JSON.stringify({deals:actual.capture.totalDeals,sumRUB:actual.capture.totalSum,
    plan:actual.scoreboardState.visualPlan,forecast:actual.dealsForecast,
    terminations:actual.pulse.reduce((sum,item)=>sum+item.terminated,0),payrollDifferenceRUB:0}));
}
console.log('Period picker: persistent choices, presets, annual chart scales, accurate labels and exact pre-change results, future limits, filtered counts and shared navigation');
