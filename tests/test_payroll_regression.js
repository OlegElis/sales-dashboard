// Run from the repository root with a local directory containing feed.json and controls.json.
'use strict';
process.env.TZ='Asia/Novosibirsk';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {dashboard}=require('./dashboard_fixture');
const Sheets=require('../pulse-sheets'),Store=require('../pulse-plan-store'),D=require('../payroll-service/domain');
const reference='9fa3689',stamp='2026-11-30T19:41:45+07:00';
const expectedHash='10784f2e37b3de778f4eb24e9d55f03d7bcdd31edec75906fb522e84a5a25690';
const directory=process.argv[2]||'out/motivation-20261130';
const read=name=>JSON.parse(fs.readFileSync(path.join(directory,name)));
const old=name=>execFileSync('git',['show',reference+':'+name],{encoding:'utf8',maxBuffer:8*1024*1024});
async function main(){
  const feed=read('feed.json'),controls=read('controls.json');
  const matrix=Sheets.normalize([feed.headers,...feed.rows],33);
  const meta=Sheets.parseMeta(controls.revision,'RawData_Pulse_B24');
  assert.equal(meta.revision,expectedHash);assert.equal(await Sheets.digest(matrix),expectedHash);
  assert.equal(meta.rowCount,matrix.length);
  const settings=Sheets.parseSettings(controls.settings);
  const shared={settings,facts:D.indexFacts(feed.rows),salary:controls.salary,sales:controls.sales};
  const models=D.readModels({},shared),owner={name:'',email:'owner@example.test',owner:true};
  assert.equal(Object.keys(models.motivation).length,72);
  assert.equal(models.motivation['2026-10'].historicalGoals.avgCheck,215000);
  const privateView=D.project(models,shared,owner,'initial',new Date(stamp));
  const previous=dashboard(old('dashboard.html'),stamp,{feed,settings,asset:old});
  const current=dashboard(fs.readFileSync('dashboard.html','utf8'),stamp,{feed,settings});
  previous.run('receiveSharedSettings('+JSON.stringify({...settings,plansGrid:Store.records(controls.sales),salaryGrid:Store.records(controls.salary)})+')');
  current.run('window.PULSE_GOOGLE_CONFIG={privatePayroll:true,payrollServiceUrl:"https://example.test/payroll"};window.PulseAccess={ready:true,admin:true};receiveSharedSettings('+JSON.stringify({...settings,plansGrid:privateView.plansGrid,payroll:privateView})+')');
  function readMonth(app,key){
    const [y,m]=key.split('-').map(Number);
    app.run('activeYear='+y+';activeYears.clear();activeMonths=new Set(['+m+']);activeDay=null;activeMop=null;selectedMops=new Set(allMops);Object.values(segmentFilters).forEach(s=>s.clear());render()');
    return {total:app.run('capture.totalZP'),staff:app.json('salaryManagers.filter(r=>r.zp!==null).map(r=>({name:r.name,total:r.zp,parts:r.bd.map(b=>[b.label,b.amount])})).sort((a,b)=>a.name.localeCompare(b.name,"ru"))')};
  }
  const rows=[];
  for(const key of Object.keys(models.motivation).sort().filter(k=>k<='2026-11')){
    const before=readMonth(previous,key),after=readMonth(current,key);
    assert.deepEqual(after,before,key+' every employee and every salary component');
    if(!before.staff.length)continue;
    assert.equal(privateView.department[key].actual,after.total,key+' department aggregation in private service');
    rows.push({month:key,staff:before.staff.length,parts:before.staff.reduce((v,r)=>v+r.parts.length,0),before:before.total,after:after.total,delta:after.total-before.total});
  }
  assert.equal(rows.length,18);
  for(const [field,total] of [['staff',140],['parts',805],['delta',0]])assert.equal(rows.reduce((v,r)=>v+r[field],0),total);
  const sum=field=>rows.reduce((v,r)=>v+r[field],0);
  assert.equal(sum('before'),sum('after'));assert.equal(rows.at(-1).month,'2026-11');
  if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify({reference,revision:expectedHash,stamp,months:rows},null,2)+'\n',{mode:0o600});
  console.log('30.11.2026 19:41:45 НСК | 18 месяцев | 140 начислений | 805 составляющих | '+sum('after').toLocaleString('ru-RU')+' ₽ | разница 0 ₽');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
