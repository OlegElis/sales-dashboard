const fs=require('node:fs'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {dashboard}=require('./dashboard_fixture');
const html=fs.readFileSync('dashboard.html','utf8');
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
run(reset+'clearProtectedView();');assert.deepEqual(json('salaryManagers'),[]);assert.equal(run('activeSalary'),null);assert.equal(element('zp-deals-tbody').innerHTML,'');
console.log('Salary modal: payroll, every component and gap, check and deal deltas, navigation, tabs, payments and logout match on the same data');
