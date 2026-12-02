'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {dashboard} = require('./dashboard_fixture');

const html = fs.readFileSync('dashboard.html','utf8');
assert.match(html,/aria-label="Предыдущий месяц" onclick="shiftReportMonth\(-1\)"/);
assert.match(html,/aria-label="Следующий месяц" onclick="shiftReportMonth\(1\)"/);
assert.match(html,/id="whole-month" onclick="selectWholeMonth\(\)"/);
const app = dashboard(html,'2026-12-02T12:00:00+07:00');
const {run,json,element} = app;
const selected=()=>json('({years:periodYears(),months:[...activeMonths],day:activeDay})');
const label=()=>[element('month-nav-title').textContent,element('month-nav-detail').textContent];
const choose=(year,month)=>run('selectReportMonth('+year+','+month+')');

choose(2026,1);
assert.deepEqual(label(),['Январь','2026']);
assert.equal(element('period-desc').textContent,'Январь 2026');
run('shiftReportMonth(-1)');
assert.deepEqual(selected(),{years:[2025],months:[12],day:null});
assert.deepEqual(label(),['Декабрь','2025']);
assert.equal(element('period-desc').textContent,'Декабрь 2025');
assert.equal(element('month-btns').children[11].getAttribute('aria-pressed'),'true');
assert.equal(element('year-btns').children.find(button=>button.textContent===2025).getAttribute('aria-pressed'),'true');
run('shiftReportMonth(1)');
assert.deepEqual(selected(),{years:[2026],months:[1],day:null});

choose(2026,12);
assert.equal(element('month-nav-next').disabled,true);
run('shiftReportMonth(1)');
assert.deepEqual(selected(),{years:[2026],months:[12],day:null});
choose(2021,1);
assert.equal(element('month-nav-prev').disabled,true);

function chooseAutumn(){
  choose(2026,9);
  element('month-btns').children[9].onclick();
  element('month-btns').children[10].onclick();
}
chooseAutumn();
assert.deepEqual(selected(),{years:[2026],months:[9,10,11],day:null});
assert.deepEqual(label(),['Сен-Ноя','2026']);
assert.equal(element('period-desc').textContent,'Сен - Ноя 2026');
assert.equal(element('heartbeat-plan-primary').textContent,'');
run('shiftReportMonth(-1)');
assert.deepEqual(selected(),{years:[2026],months:[8],day:null});
chooseAutumn();
run('shiftReportMonth(1)');
assert.deepEqual(selected(),{years:[2026],months:[12],day:null});

run('selectWholeYear()');
assert.deepEqual(label(),['2026 год','']);
assert.equal(element('period-desc').textContent,'2026 · весь год');
assert.equal(element('month-nav-next').disabled,true);
run('shiftReportMonth(-1)');
assert.deepEqual(selected(),{years:[2025],months:[12],day:null});
run('selectWholeYear();shiftReportMonth(1)');
assert.deepEqual(selected(),{years:[2026],months:[1],day:null});

choose(2025,12);
const chooseDay=()=>element('day-btns').children[27].onclick();
chooseDay();
assert.equal(selected().day,28);
assert.deepEqual(label(),['28 декабря','весь месяц ×']);
assert.equal(element('whole-month').disabled,false);
assert.equal(element('period-desc').textContent,'Декабрь 2025');
run('selectWholeMonth()');
assert.deepEqual(label(),['Декабрь','2025']);
assert.equal(element('whole-month').disabled,true);
chooseDay();
chooseDay();
assert.equal(selected().day,null);
chooseDay();
run('shiftReportMonth(1)');
assert.deepEqual(selected(),{years:[2026],months:[1],day:null});

const november=dashboard(html,'2026-11-28T13:00:00+07:00');
const plan=(app)=>[app.element('heartbeat-plan-primary').textContent,app.element('heartbeat-plan-detail').textContent];
const line=(app)=>app.element('heartbeat-area').children[0].children.find(node=>node.getAttribute('class')==='pulse-plan');
november.run('settings.planMonths["2026-11"]={total:110};selectReportMonth(2026,11)');
assert.equal(november.run('heartbeatModel().plan'),110/30);
assert.deepEqual(plan(november),['план 3,7 в день','· нужно 1,3 в день']);
assert.match(november.element('heartbeat-plan').title,/110 ÷ 30 календарных дней.*110 − факт месяца на сегодня 106.*÷ 3 календ. дн., включая сегодня/);
assert.ok(line(november));
november.run('selectReportDay(17)');
assert.equal(november.element('heartbeat-plan-detail').textContent,'· нужно 1,3 в день');
november.run('settings.planMonths["2026-11"]={total:100};selectReportMonth(2026,11)');
assert.deepEqual(plan(november),['план 3,3 в день','· план выполнен']);
november.run('settings.planMonths["2025-12"]={total:100};selectReportMonth(2025,12)');
assert.deepEqual(plan(november),['план 3,2 в день','· факт 3,3 в день']);
assert.match(november.element('heartbeat-plan').title,/Факт за месяц 102 ÷ 31 календарных дней/);
november.run('segmentFilters.products.add("ВКИ");render()');
assert.deepEqual(plan(november),['план не задан','']);
assert.equal(line(november),undefined);
assert.match(november.element('heartbeat-area').children[0].getAttribute('viewBox'),/ 50$/);
console.log('Month navigator: shared controls, year boundaries, current-month limit, range, year, day reset and calendar-day plan captions verified');
