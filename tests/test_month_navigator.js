'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {dashboard} = require('./dashboard_fixture');

const html = fs.readFileSync('dashboard.html','utf8');
assert.match(html,/aria-label="Предыдущий месяц" onclick="shiftReportPeriod\(-1\)"/);
assert.match(html,/aria-label="Следующий месяц" onclick="shiftReportPeriod\(1\)"/);
assert.match(html,/id="whole-month" onclick="selectWholeMonth\(\)" aria-label="Весь месяц"/);
assert.doesNotMatch(html,/id="heartbeat-plan(?:-primary|-detail)?"/);
const app = dashboard(html,'2026-12-03T12:00:00+07:00');
const {run,json,element} = app;
const selected=()=>json('({years:periodYears(),months:[...activeMonths],day:activeDay})');
const label=()=>[element('month-nav-title').textContent,element('month-nav-detail').textContent];
const choose=(year,month)=>run('selectReportMonth('+year+','+month+')');

run('render()');
assert.deepEqual(selected(),{years:[2026],months:[12],day:null});
assert.deepEqual(label(),['Декабрь','2026']);
assert.equal(element('whole-month').hidden,true);
const today=element('day-btns').children[2];
assert.match(today.className,/\btoday\b/);
assert.equal(today.getAttribute('aria-pressed'),'false');

choose(2026,1);
assert.deepEqual(label(),['Январь','2026']);
assert.equal(element('period-desc').textContent,'Январь 2026');
run('shiftReportPeriod(-1)');
assert.deepEqual(selected(),{years:[2025],months:[12],day:null});
assert.deepEqual(label(),['Декабрь','2025']);
assert.equal(element('period-desc').textContent,'Декабрь 2025');
run('openPeriodPicker()');
assert.equal(element('period-picker-year').textContent,2025);
assert.equal(element('period-options').children[11].getAttribute('aria-pressed'),'true');
run('shiftReportPeriod(1)');
assert.deepEqual(selected(),{years:[2026],months:[1],day:null});

choose(2026,12);
assert.equal(element('month-nav-next').disabled,true);
run('shiftReportPeriod(1)');
assert.deepEqual(selected(),{years:[2026],months:[12],day:null});
choose(2021,1);
assert.equal(element('month-nav-prev').disabled,true);

run('applyReportPeriod({unit:"quarter",year:2026,value:4})');
assert.deepEqual(selected(),{years:[2026],months:[10,11,12],day:null});
assert.deepEqual(label(),['4 кв. 2026','']);
assert.equal(element('period-desc').textContent,'4 кв. 2026');
assert.equal(run('heartbeatModel().planTip'),null);
run('shiftReportPeriod(-1)');
assert.deepEqual(selected(),{years:[2026],months:[7,8,9],day:null});
run('shiftReportPeriod(1)');
assert.deepEqual(selected(),{years:[2026],months:[10,11,12],day:null});

run('selectWholeYear()');
assert.deepEqual(label(),['2026 год','']);
assert.equal(element('period-desc').textContent,'2026 год');
assert.equal(element('month-nav-next').disabled,true);
run('shiftReportPeriod(-1)');
assert.deepEqual(selected(),{years:[2025],months:[],day:null});
run('shiftReportPeriod(1)');
assert.deepEqual(selected(),{years:[2026],months:[],day:null});

choose(2025,12);
const chooseDay=()=>element('day-btns').children[27].onclick();
chooseDay();
assert.equal(selected().day,28);
assert.deepEqual(label(),['28 декабря','']);
assert.equal(element('whole-month').hidden,false);
assert.equal(element('period-desc').textContent,'Декабрь 2025');
run('selectWholeMonth()');
assert.deepEqual(label(),['Декабрь','2025']);
assert.equal(element('whole-month').hidden,true);
chooseDay();
chooseDay();
assert.equal(selected().day,null);
chooseDay();
run('shiftReportPeriod(1)');
assert.deepEqual(selected(),{years:[2026],months:[1],day:null});

const november=dashboard(html,'2026-11-28T13:00:00+07:00');
const part=(app,cls)=>app.element('heartbeat-area').children[0].children.find(node=>node.getAttribute('class')===cls);
function hoverPlan(app){
  const line=part(app,'pulse-plan'),hit=part(app,'pulse-plan-hit'),tip=app.element('heartbeat-tip');
  assert.equal(line.getAttribute('stroke-dasharray'),'2 4');
  for(const attr of ['x1','x2','y1','y2'])assert.equal(hit.getAttribute(attr),line.getAttribute(attr));
  hit.onpointerenter();
  assert.equal(tip.hidden,false);
  const text=tip.textContent;
  hit.onpointerleave();
  assert.equal(tip.hidden,true);
  assert.equal(hit.getAttribute('aria-label'),text);
  return text;
}
november.run('settings.planMonths["2026-11"]={total:110};selectReportMonth(2026,11)');
assert.equal(november.run('heartbeatModel().plan'),110/30);
assert.equal(hoverPlan(november),'План 3,7 в день · нужно 1,3 в день');
november.run('selectReportDay(17)');
assert.equal(hoverPlan(november),'План 3,7 в день · нужно 1,3 в день');
november.run('settings.planMonths["2026-11"]={total:100};selectReportMonth(2026,11)');
assert.equal(hoverPlan(november),'План 3,3 в день · план выполнен');
november.run('settings.planMonths["2025-12"]={total:100};selectReportMonth(2025,12)');
assert.equal(hoverPlan(november),'План 3,2 в день · факт 3,3 в день');
november.run('segmentFilters.products.add("ВКИ");render()');
assert.equal(november.element('board-deals-plan').title,'План не задан');
assert.equal(part(november,'pulse-plan'),undefined);
assert.equal(part(november,'pulse-plan-hit'),undefined);
assert.match(november.element('heartbeat-area').children[0].getAttribute('viewBox'),/ 50$/);
console.log('Month navigator: shared controls, year boundaries, current-month limit, range, year, day reset and calendar-day plan tooltips verified');
