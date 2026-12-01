'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const P=require('../pulse-plans'),{dashboard,translateEmptyConversion}=require('./dashboard_fixture');
process.env.TZ='Asia/Novosibirsk';
const stamp='2026-11-29T12:18:11+07:00',settings=JSON.parse(fs.readFileSync('out/google-access/settings-source.json'));
const before=dashboard(execFileSync('git',['show','31273e5:dashboard.html'],{encoding:'utf8'}),stamp),after=dashboard(fs.readFileSync('dashboard.html','utf8'),stamp);
const archive=P.migrate(settings),planGrid=P.encode(archive);
assert.deepEqual(P.encode(P.decode(planGrid)),planGrid);
before.run('receiveSharedSettings('+JSON.stringify(settings)+');');
after.run('receiveSharedSettings({...'+JSON.stringify(settings)+',plansGrid:'+JSON.stringify(planGrid)+'});');
after.run('receiveSharedSettings({...'+JSON.stringify(settings)+',plansGrid:'+JSON.stringify(planGrid)+',salaryGrid:encodeSalary(ZP_PARAMS)});');
function compare(year,months,days=null){
  const setup=`activeYear=${year};activeYears.clear();activeMonths=new Set(${JSON.stringify(months)});activeDay=${days};activeMop=null;selectedMops=new Set(allMops);render();`;
  for(const app of [before,after])app.run(setup);
  const snapshot=`({plan:capture.plan,amount:scoreboardState.periodAmountPlan,
   products:Object.fromEntries(productPlanNames().map(n=>[n,productTarget(n).target]).filter(([,t])=>t!==null)),
   staff:capture.managers.map(({name,zp,bd})=>({name,zp,bd})),payroll:capture.totalZP})`;
  const actual=after.json(snapshot),expected=before.json(snapshot);
  translateEmptyConversion(expected.staff);
  assert.deepEqual(actual,expected,year+' '+months+' день '+days);
  if(months.length===1){
    const month=String(months[0]).padStart(2,'0');
    const params=after.json("salaryParamsFor('"+year+"-"+month+"')");
    const old=expected.plan;assert.deepEqual(params,{deals:old.deals,avgCheck:old.avgCheck,conv1:old.conv1,conv24:old.conv24});
    return {count:actual.staff.filter(r=>r.zp!==null).length,payroll:actual.payroll};
  }
}
let staff=0,paidMonths=0,payroll=0,checks=0;
for(const key of Object.keys(archive)){
  const [year,month]=key.split('-').map(Number),r=compare(year,[month]);
  staff+=r.count;payroll+=r.payroll;paidMonths+=Number(r.count>0);checks++;
}
for(const selection of [[2025,[]],[2026,[]],[2026,[10,11]],[2026,[11],14]])compare(...selection);
if(process.env.PULSE_CHECK_NOVEMBER==='1'){
  assert.equal(staff,140);assert.equal(paidMonths,18);assert.equal(payroll,20120094);
}
console.log('Migrated months: '+checks+'. Entire salary breakdown matched in '+paidMonths+' months, '+staff+' accruals, '+payroll+' RUB. Four additional period selections passed.');
