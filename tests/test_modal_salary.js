const fs=require('node:fs'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {dashboard}=require('./dashboard_fixture');
const html=fs.readFileSync('dashboard.html','utf8');
const control=JSON.parse(fs.readFileSync(process.env.PULSE_STAFF_CONTROLS || 'out/cockpit/staff-controls.json', 'utf8')).salaryCard;
const original=execFileSync('git',['show','b3944ef:dashboard.html'],{encoding:'utf8'});
const reset='Object.values(segmentFilters).forEach(s=>s.clear());activeYears.clear();activeYear=2026;activeMonths=new Set([11]);activeDay=null;activeMop=null;selectedMops=new Set(allMops);';
const current=dashboard(html),before=dashboard(original),{run,json,element}=current;
for(const setup of ['', 'activeDay=14;', 'activeMonths=new Set([10]);','activeMonths=new Set([10,11]);','segmentFilters.products.add("ВКИ");']){
  for(const app of [current,before])app.run(reset+setup+'render();');
  assert.deepEqual(json('capture'),before.json('capture'),'All manager amounts, counts, conversion and salary components unchanged: '+setup);
}
assert.equal(run('calcZP.toString()'),before.run('calcZP.toString()'),'Salary formula itself is unchanged');
run(reset+'render();const salaryTest=salaryManagers.find(r=>r.name==='+JSON.stringify(control.person)+');');
const plan=json('salaryPlanDetails(salaryTest)');
assert.deepEqual(plan.rows.map(r=>r.amount),control.amounts);
assert.deepEqual(plan.rows.map(r=>r.gap),control.gaps);
assert.deepEqual([plan.gap,plan.potential,plan.needed1,plan.needed24,plan.checkStep,plan.kpiStep],control.details);
for(const m of json('salaryManagers.filter(r=>r.zp!==null).map(r=>({zp:r.zp,p:salaryPlanDetails(r)}))')){
  assert.ok(m.p.rows.every(r=>r.gap>=0));assert.equal(m.p.potential,m.zp+m.p.gap);
}
assert.equal(run('salaryPlanDetails({...salaryTest,zp:null})'),null);
assert.equal(run('salaryPlanDetails({...salaryTest,calculation:null})'),null);
run('openZpModal(salaryTest.name,salaryTest.zp,salaryTest.bd,salaryTest.conv,salaryTest.d,salaryTest.rows);');
assert.equal(element('zp-total').textContent.replace(/\s/g,''),control.salary+'₽');
assert.ok(element('zp-gap').textContent.replace(/\s/g,'').includes(String(control.details[0])));
assert.match(element('zp-deal-summary').textContent,/24 сделки.*447 тыс.*9%/);
assert.match(element('zp-deals-tbody').innerHTML,/class="zp-payment-track"/);
assert.doesNotMatch(element('zp-deals-tbody').innerHTML,/<small>Остаток:/,'Balance is in title, not a second row');
assert.match(element('zp-deals-tbody').innerHTML,/title="Остаток:/);
run('selectSalaryTab("deals");navigateSalary(1);');
assert.equal(run('activeSalary.name'),run('salaryManagers[1].name'));
assert.equal(run('salaryTab'),'deals');assert.equal(element('zp-panel-deals').hidden,false);
run('navigateSalary(-1);navigateSalary(-1);');assert.equal(run('activeSalary.name'),run('salaryManagers[0].name'));
assert.equal(element('zp-prev').disabled,true);
run('selectSalaryTab("conversion");');assert.equal(element('zp-panel-conversion').hidden,false);
assert.match(element('zp-conv-detail').innerHTML,/132/);assert.match(element('zp-conv-detail').innerHTML,/38/);
run('closeZpModal();');assert.equal(element('zp-overlay').open,false);
run('activeMonths=new Set([10,11]);render();');assert.match(run('salaryUnavailable(salaryTest)'),/одного месяца/);
run(reset+'segmentFilters.products.add("ВКИ");');assert.match(run('salaryUnavailable(salaryTest)'),/отборе части продаж/);
run(reset+'clearProtectedView();');assert.deepEqual(json('salaryManagers'),[]);assert.equal(run('activeSalary'),null);assert.equal(element('zp-deals-tbody').innerHTML,'');
console.log('Salary modal: all prior payroll results unchanged; plan gaps and amounts; navigation, tabs, linked payments and logout cleanup passed');
