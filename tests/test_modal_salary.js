const fs=require('node:fs'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {dashboard}=require('./dashboard_fixture');
const html=fs.readFileSync('dashboard.html','utf8');
const feed=JSON.parse(fs.readFileSync(process.env.PULSE_FEED||'out/legacy-pulse-feed.json','utf8')).rows;
const original=execFileSync('git',['show','b3944ef:dashboard.html'],{encoding:'utf8'});
const reset='Object.values(segmentFilters).forEach(s=>s.clear());activeYears.clear();activeYear=2026;activeMonths=new Set([11]);activeDay=null;activeMop=null;selectedMops=new Set(allMops);';
const current=dashboard(html),before=dashboard(original),{run,json,element}=current;
const reference=dashboard(execFileSync('git',['show','31273e5:dashboard.html'],{encoding:'utf8'}));
for(const setup of ['', 'activeDay=14;', 'activeMonths=new Set([10]);','activeMonths=new Set([10,11]);','segmentFilters.products.add("ВКИ");']){
  for(const app of [current,before])app.run(reset+setup+'render();');
  assert.deepEqual(json('capture'),before.json('capture'),'All manager amounts, counts, conversion and salary components unchanged: '+setup);
}
for(const deals of [0,1,15,16,18,22])for(const rate of [0,14,15,24,25,45,65,80]){
  const args=JSON.stringify([deals,200000*deals,rate,rate,12,30,800,1,20,'01.02.2024']);
  assert.deepEqual(current.json('calcZP(...'+args+')'),before.json('calcZP(...'+args+')'),'Component, rounding and formula at threshold '+rate+' / '+deals);
}
const select=reset+'render();const salaryTest=salaryManagers.find(r=>r.zp!==null);';
run(select);reference.run(select);
const plan=json('salaryPlanDetails(salaryTest)');
assert.deepEqual(plan,reference.json('salaryPlanDetails(salaryTest)'),'Salary calculator details match the pre-plans version on exactly the same data');
for(const m of json('salaryManagers.filter(r=>r.zp!==null).map(r=>({zp:r.zp,p:salaryPlanDetails(r)}))')){
  assert.ok(m.p.rows.every(r=>r.gap>=0));assert.equal(m.p.potential,m.zp+m.p.gap);
}
assert.equal(run('salaryPlanDetails({...salaryTest,zp:null})'),null);
assert.equal(run('salaryPlanDetails({...salaryTest,calculation:null})'),null);
const open='openZpModal(salaryTest.name,salaryTest.zp,salaryTest.bd,salaryTest.conv,salaryTest.d,salaryTest.rows);';
run(open);reference.run(open);
for(const id of ['zp-total','zp-gap','zp-deal-summary'])assert.equal(element(id).textContent,reference.element(id).textContent);
assert.match(element('zp-deals-tbody').innerHTML,/class="zp-payment-track"/);
assert.doesNotMatch(element('zp-deals-tbody').innerHTML,/<small>Остаток:/,'Balance is in title, not a second row');
assert.match(element('zp-deals-tbody').innerHTML,/title="Остаток:/);
const meetingsBody=element('zp-meetings-tbody');
function checkMeetingList(months,day=null,source=null){
  const name=run('activeSalary.name');
  const meetings=feed.filter(r=>r[0]==='meeting'&&r[6]===name&&r[3].startsWith('2026-')&&months.includes(+r[3].slice(5,7))&&
    (day===null||+r[3].slice(8)<=day)&&(!source||r[7]===source)).sort((a,b)=>a[3].localeCompare(b[3]));
  assert.ok(meetings.length,'The fixture covers a manager with conducted meetings');
  assert.equal(element('zp-tab-meetings').textContent,'Встречи · '+meetings.length);
  assert.equal(run('activeSalary.d.meetings'),meetings.length);
  assert.deepEqual([...meetingsBody.innerHTML.matchAll(/href="([^"]+)"/g)].map(match=>match[1]),meetings.map(r=>r[15]));
}
run('selectSalaryTab("meetings")');
assert.equal(element('zp-panel-meetings').hidden,false);
assert.equal(element('zp-tab-meetings').getAttribute('aria-selected'),'true');
assert.equal(element('zp-panel-deals').hidden,true);
checkMeetingList([11]);
run('navigateSalary(1);');
assert.equal(run('activeSalary.name'),run('salaryManagers[1].name'));
assert.equal(run('salaryTab'),'meetings');
checkMeetingList([11]);
run('navigateSalary(-1);');
run('selectSalaryTab("deals");navigateSalary(1);');
assert.equal(run('activeSalary.name'),run('salaryManagers[1].name'));
assert.equal(run('salaryTab'),'deals');assert.equal(element('zp-panel-deals').hidden,false);
run('navigateSalary(-1);navigateSalary(-1);');assert.equal(run('activeSalary.name'),run('salaryManagers[0].name'));
assert.equal(element('zp-prev').disabled,true);
run('selectSalaryTab("conversion");');assert.equal(element('zp-panel-conversion').hidden,false);
assert.match(element('zp-conv-detail').innerHTML,/Детализация конверсий/);
run('closeZpModal();');assert.equal(element('zp-overlay').open,false);
run('activeMonths=new Set([10,11]);render();');assert.match(run('salaryUnavailable(salaryTest)'),/одного месяца/);
run(reset+'segmentFilters.products.add("ВКИ");');assert.match(run('salaryUnavailable(salaryTest)'),/отборе части продаж/);
const openManagerRow=`{
  const manager=salaryManagers.find(row=>row.d.meetings>0);
  document.getElementById('rtbody').children.find(row=>row.dataset.name===manager.name).onclick({target:{closest:()=>null}});
}`;
for(const [months,day,source] of [[[11],14,'OFB'],[[10,11],null,null]]){
  run(reset+'activeMonths=new Set('+JSON.stringify(months)+');activeDay='+day+';'+
    (source?'segmentFilters.sources.add('+JSON.stringify(source)+');':'')+'render();'+openManagerRow+'selectSalaryTab("meetings");');
  checkMeetingList(months,day,source);
}
run(reset+'allRows=allRows.filter(row=>row._kind!=="meeting");render();'+
  '{const r=salaryManagers[0];openZpModal(r.name,r.zp,r.bd,r.conv,r.d,r.rows);}');
assert.equal(element('zp-tab-meetings').textContent,'Встречи · 0');
assert.match(meetingsBody.innerHTML,/Нет проведённых встреч за выбранный период/);
run(reset+'clearProtectedView();');assert.deepEqual(json('salaryManagers'),[]);assert.equal(run('activeSalary'),null);assert.equal(element('zp-deals-tbody').innerHTML,'');
assert.equal(meetingsBody.innerHTML,'');assert.equal(element('zp-tab-meetings').textContent,'Встречи');
console.log('Salary modal: payroll, payments, conducted meetings by manager, period and channel, navigation, tabs and logout passed');
