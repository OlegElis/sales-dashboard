'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),cp=require('node:child_process');
const {dashboard}=require('./dashboard_fixture');
const html=fs.readFileSync('dashboard.html','utf8'),old=cp.execFileSync('git',['show','31273e5:dashboard.html'],{encoding:'utf8'});
const current=dashboard(html,'2026-11-29T12:18:11+07:00'),before=dashboard(old,'2026-11-29T12:18:11+07:00');
const settings=JSON.parse(fs.readFileSync('out/google-access/settings-source.json','utf8'));
const snapM=m=>`activeYear=2026;activeYears.clear();activeMonths=new Set([${m}]);activeDay=null;activeMop=null;selectedMops=new Set(allMops);render();`;
for(const app of [before,current])app.run('receiveSharedSettings('+JSON.stringify(settings)+');'+snapM(11));
const money='capture.managers.map(({name,zp,bd})=>[name,zp,bd.map(x=>x.amount)])';
assert.deepEqual(current.json(money),before.json(money));
current.run(`
const specificMonth=PulsePlans.month();
specificMonth.mode='managers';specificMonth.template.products.БФЛ={total:8,separate:8,check:200};
specificMonth.template.products.ВКИ={total:3,separate:1,check:50};
specificMonth.template.collection=350;specificMonth.template.conv1=20;specificMonth.template.conv24=52;
const workingRoster=planRoster('2026-11',specificMonth);
const selectedName=workingRoster.find(n=>salaryManagers.some(r=>r.name===n&&r.zp!==null));
specificMonth.members[selectedName]={included:true,personal:PulsePlans.copy(specificMonth.template)};
specificMonth.members[selectedName].personal.products.БФЛ={total:21,separate:21,check:255};
salesMonths['2026-11']=specificMonth;selectedMops=new Set(allMops);render();
`);
assert.deepEqual(current.json(money),before.json(money),'Personal sales targets must never change payroll');
assert.equal(current.run('managerSalesPlan(selectedName).deals'),22);
assert.equal(current.run("managerSalesPlan([...NO_ZP_MOPS][0])"),null);
assert.ok(current.run("capture.plan.total===PulsePlans.department(specificMonth,workingRoster).deals"));
current.run("specificMonth.mode='department';specificMonth.department=PulsePlans.copy(specificMonth.template);render();");
assert.equal(current.run('managerSalesPlan(selectedName)'),null);
assert.equal(current.run('capture.plan.total'),9);
assert.equal(current.run('scoreboardState.periodAmountPlan'),1650000);
assert.deepEqual(current.json(money),before.json(money));
for(const app of [before,current])app.run(snapM(10));
assert.deepEqual(current.json(money),before.json(money));
assert.equal(current.run("salaryParamsFor('2026-10').avgCheck"),215000);
assert.equal(current.run("salaryParamsFor('2027-01').avgCheck"),225000);
const facts=current.json("salesByProduct((activeMonths=new Set([11]),selectedMops=new Set(allMops),productPeriodRows(true)))");
const auditPath='out/plans-audit-20261129/crm-products.json';
const example=current.json('saleItems({_products:["Услуги по банкротству физ. лица (ОБ)","Депозит АУ (ОБ)"],_service:"Банкротство",_group:"БФЛ"}).names.size');
assert.equal(example,1,'Trustee deposit alone does not create an add-on');
assert.equal(current.run('productPlanNames().some(isTrusteeDeposit)'),false);
if(process.env.PULSE_CHECK_NOVEMBER==='1'){
 const source=JSON.parse(fs.readFileSync(auditPath));delete source['Депозит АУ'];
 assert.deepEqual(Object.keys(facts).sort(),Object.keys(source).sort());
 for(const [n,f] of Object.entries(facts)){assert.equal(f.separate,source[n].separate);assert.equal(f.embedded,source[n].embedded);assert.equal(f.total,f.separate+f.embedded);}
 assert.equal(Object.values(facts).reduce((s,v)=>s+v.separate,0),107);
 assert.deepEqual(current.json(`(()=>{const rows=productPeriodRows(),deposit=rows.filter(r=>r._products.some(isTrusteeDeposit)),addon=r=>saleItems(r).names.size>1;
   return [deposit.length,deposit.filter(r=>!addon(r)).length,rows.filter(addon).length,rows.reduce((s,r)=>s+parseSum(r[COL.sum]),0)];})()`),[93,55,38,24226000]);
}
console.log('Sales integration: department/manager plans, actual contracts, archive, monthly payroll isolated from both modes');
