'use strict';
process.env.TZ='Asia/Novosibirsk';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {dashboard}=require('./dashboard_fixture');
const Sheets=require('../pulse-sheets'),Store=require('../pulse-plan-store'),Plans=require('../pulse-plans');
const {fixture,names}=require('./motivation_fixture');

const reference='e9d3a5c',stamp='2026-11-30T19:41:45+07:00';
const old=name=>execFileSync('git',['show',reference+':'+name],{encoding:'utf8',maxBuffer:8*1024*1024});
const read=name=>fs.readFileSync(name,'utf8');
const activeURL={privatePayroll:true,payrollServiceUrl:'https://example.test/payroll'};
function openVersion(before,feed,controls,date,owner){
  const settings=Sheets.parseSettings(controls.settings),source=before?old:read;
  const app=dashboard(source('dashboard.html'),date,{asset:source,feed,settings});
  app.run('window.PULSE_GOOGLE_CONFIG={privatePayroll:true,payrollServiceUrl:""};window.PulseAccess={ready:true,admin:'+owner+',mode:"google"};');
  app.run('receiveSharedSettings('+JSON.stringify({...settings,plansGrid:Store.records(controls.sales),salaryGrid:Store.records(controls.salary)})+');');
  return app;
}
function month(app,key){
  const [y,m]=key.split('-').map(Number);
  app.run('activeYear='+y+';activeYears.clear();activeMonths=new Set(['+m+']);activeDay=null;activeMop=null;selectedMops=new Set(allMops);render();');
  return {total:app.run('capture.totalZP'),staff:app.json('capture.managers.map(r=>({name:r.name,total:r.zp,parts:r.bd.map(b=>[b.label,b.amount])})).sort((a,b)=>a.name.localeCompare(b.name,"ru"))')};
}
function dialogSalary(app,name){
  app.run('(()=>{const r=salaryManagers.find(r=>r.name==='+JSON.stringify(name)+');openZpModal(r.name,r.zp,r.bd,r.conv,r.d,r.rows)})()');
  return app.element('zp-total').textContent;
}
async function main(){
  for(const url of ['',null,'    '])assert.equal(Store.usesPrivatePayroll({privatePayroll:true,payrollServiceUrl:url}),false);
  assert.equal(Store.usesPrivatePayroll({...activeURL,privatePayroll:false}),false);
  assert.equal(Store.usesPrivatePayroll(activeURL),true);
  const dir='out/motivation-20261130',feed=JSON.parse(read(path.join(dir,'feed.json'))),controls=JSON.parse(read(path.join(dir,'controls.json')));
  const revision=Sheets.parseMeta(controls.revision,'RawData_Pulse_B24').revision;
  assert.equal(revision,'10784f2e37b3de778f4eb24e9d55f03d7bcdd31edec75906fb522e84a5a25690');
  assert.equal(await Sheets.digest(Sheets.normalize([feed.headers,...feed.rows],33)),revision);
  const previous=openVersion(true,feed,controls,stamp,true);
  const owner=openVersion(false,feed,controls,stamp,true),reader=openVersion(false,feed,controls,stamp,false);
  const history={months:0,paid:0,parts:0,total:0};
  for(const key of previous.json('Object.keys(ZP_PARAMS).sort()').filter(k=>k<='2026-11')){
    const expected=month(previous,key);
    for(const app of [owner,reader])assert.deepEqual(month(app,key),expected,key+' every manager and component');
    const payments=expected.staff.filter(r=>r.total!=null);
    if(payments.length){
      history.months++;history.paid+=payments.length;history.total+=expected.total;
      history.parts+=payments.reduce((sum,r)=>sum+r.parts.length,0);
    }
  }
  assert.deepEqual(history,{months:18,paid:140,parts:805,total:20140556});
  const referenceMonth=month(previous,'2026-11');
  for(const app of [owner,reader]){
    assert.deepEqual(month(app,'2026-11'),referenceMonth,'Every manager, including rows without pay, and every salary component');
    for(const row of referenceMonth.staff.filter(r=>r.total!=null))assert.equal(dialogSalary(app,row.name),dialogSalary(previous,row.name));
  }
  const paid=referenceMonth.staff.filter(r=>r.total!=null);
  assert.ok(paid.length>1);assert.equal(paid.reduce((a,r)=>a+r.total,0),referenceMonth.total);
  const f=await fixture(),future={rows:f.matrix.slice(1).map(row=>row.map(v=>typeof v==='string'?v.replaceAll('2026-11','2026-12').replaceAll('30.11.2026','30.12.2026'):v))};
  const sales=Plans.decode(Store.records(f.pub.get('Планы')));
  const dec=sales['2026-12'];dec.members[names[0]].included=false;dec.template.conv1=87;
  const salary=f.pub.get('Параметры ЗП').map(row=>row[0]==='2026-12'&&row[2]==='Сделки, шт.'?[...row.slice(0,3),23]:row);
  const input={settings:f.pub.get('Настройки_Пульса'),sales:[Store.HEADER,...Plans.encode(sales)],salary};
  const before=openVersion(true,future,input,'2026-12-30T19:41:45+07:00',true);
  const after=openVersion(false,future,input,'2026-12-30T19:41:45+07:00',false);
  assert.deepEqual(month(after,'2026-12'),month(before,'2026-12'));
  assert.ok(after.run('salaryManagers.find(r=>r.name==='+JSON.stringify(names[0])+').zp')>0);
  assert.equal(after.run('salaryManagers[0].calculation.params.deals'),23);
  after.run('receivePayView({unavailable:true,plansGrid:[],motivationGrid:[]})');
  assert.equal(after.run('payrollView'),null,'A previously cached private response cannot block the shared mode');
  after.run('window.PULSE_GOOGLE_CONFIG='+JSON.stringify(activeURL)+';receivePayView({unavailable:true,plansGrid:[],motivationGrid:[]});openPlans()');
  assert.equal(after.run('canSeeSalary('+JSON.stringify(names[0])+')'),false);
  assert.equal(after.element('plans-status').textContent,'Данные недоступны');
  const summary={reference,revision,date:stamp,history,managerRows:referenceMonth.staff.length,paid:paid.length,parts:paid.reduce((n,r)=>n+r.parts.length,0),total:referenceMonth.total,highestDifference:0};
  if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(summary,null,2)+'\n');
  console.log(JSON.stringify(summary));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
