'use strict';
process.env.TZ='Asia/Novosibirsk';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {dashboard}=require('./dashboard_fixture'),D=require('../payroll-service/domain'),M=require('../pulse-motivation');
const {fixture,names,stamp}=require('./motivation_fixture');
async function main(){
  const f=await fixture(),tables=await f.repo.load(),shared=await f.repo.shared(tables),models=D.readModels(tables,shared);
  const owner={email:'owner@example.test',owner:true,name:'Тестовый владелец'},preview=D.project(models,shared,owner,'initial',new Date(stamp));
  const app=dashboard(fs.readFileSync('dashboard.html','utf8'),stamp,{feed:{rows:f.matrix.slice(1)},settings:shared.settings});
  const {element:el,json,run}=app,[name]=names;
  const press=dataset=>el('plans-dialog').emit('click',{target:{closest:()=>({dataset})}});
  const select=()=>press({person:name}),detail=el('plans-detail');
  detail.querySelector=s=>s==='[aria-invalid="true"]'?null:{innerHTML:'',textContent:''};
  run('window.PULSE_GOOGLE_CONFIG={privatePayroll:true,payrollServiceUrl:"https://example.test/payroll"};window.PulseAccess={ready:true,admin:true,mode:"google",version:1}; installPlans();');
  run('receiveSharedSettings('+JSON.stringify({...shared.settings,payroll:preview,plansGrid:preview.plansGrid})+');');
  run('activeYear=2026;activeMonths=new Set([12]);selectedMops=new Set(allMops);openPlans();');
  await press({planTab:'motivation'});await select();
  assert.match(detail.innerHTML,/data-mot-field="salary"[^>]*disabled/);
  const change=async v=>{
    const input=el('test-salary');input.dataset.motField='salary';input.value=String(v);input.validity={badInput:false};
    await detail.emit('input',{target:input});
  };
  await press({payMode:'personal'});await change(42000);
  assert.equal(run('editorMotivation().personal['+JSON.stringify(name)+'].salary'),42000);
  assert.match(el('plans-list').innerHTML,/личн\./);
  const december=run('forecastInEditor(planEditor.key,editMonth(),editorMotivation(),planEditor.name).salary(100)');
  assert.equal(december,166000);
  await press({payMode:'template'});assert.deepEqual(json('editorMotivation().personal'),{});
  assert.equal(run('forecastInEditor(planEditor.key,editMonth(),editorMotivation(),planEditor.name).salary(100)'),154000);
  await press({payMode:'personal'});await change(42000);
  await press({action:'forward'});el('plans-through').value='2027-02';await press({action:'copy-through'});
  await press({shift:'1'});await select();await change(44000);
  await press({shift:'1'});await select();
  const own=k=>json('editorMotivation('+JSON.stringify(k)+').personal')[name].salary;
  assert.equal(own('2027-02'),42000);assert.equal(own('2026-12'),42000);
  await press({action:'copy-previous'});assert.equal(own('2027-02'),44000);
  assert.deepEqual(json("editMonth('2027-02')"),json("editMonth('2026-12')"));
  const actor={email:'reader@example.test',owner:false,name},reader=D.project(models,shared,actor,'initial',new Date(stamp));
  run('clearPlanEditor();window.PulseAccess.admin=false;receiveSharedSettings('+JSON.stringify({...shared.settings,payroll:reader,plansGrid:reader.plansGrid})+');openPlans();');
  await press({planTab:'motivation'});await select();
  assert.equal(el('plans-save').hidden,true);assert.equal(el('plans-footer-actions').hidden,true);
  assert.deepEqual(json('planRoster(planEditor.key,editMonth())'),[name]);
  await press({person:names[1]});assert.equal(run('planEditor.name'),name);
  await press({payMode:'personal'});await change(80808);assert.equal(run('planEditor.dirty.size'),0);
  assert.equal(run('canSeeSalary('+JSON.stringify(names[1])+')'),false);
  assert.equal(run('salaryManagers.some(r=>r.name==='+JSON.stringify(names[1])+')'),false);
  assert.equal(M.decode(preview.motivationGrid)['2026-11'].historicalGoals.avgCheck,225000);
  const key='2026-12',future='2026-12-31T12:00:00+07:00',futureRows=structuredClone(f.matrix.slice(1));
  const decemberModel=structuredClone(models.sales[key]);decemberModel.members[names[2]].included=false;
  const rule=structuredClone(models.motivation[key]);rule.personal[names[1]]={salary:40500,conversionMonths:1};
  const leader='Кривчикова Мария Ивановна';
  decemberModel.members[leader]={included:true};
  for(const [person,deals] of [[names[1],22],[names[2],8],[leader,5]]){
    const source=futureRows.find(r=>r[0]==='deal');
    for(let i=0;i<deals;i++){
      const row=[...source],id=String(1000+futureRows.length);
      Object.assign(row,{1:id,2:id,3:'2026-12-23',6:person,15:'https://stopdolg.bitrix24.ru/crm/deal/details/'+id+'/'});
      futureRows.push(row);
    }
  }
  futureRows[0][3]='2026-12-31';futureRows[0][20]=String(futureRows.length-1);
  const nextModels=D.applyEdits(models,{[key]:{sales:decemberModel,motivation:rule}});
  const futureShared={...shared,facts:D.indexFacts(futureRows)};
  const futureView=D.project(nextModels,futureShared,owner,'updated',new Date(future));
  const real=dashboard(fs.readFileSync('dashboard.html','utf8'),future,{feed:{rows:futureRows},settings:shared.settings});
  real.run('window.PULSE_GOOGLE_CONFIG={privatePayroll:true,payrollServiceUrl:"https://example.test/payroll"};window.PulseAccess={ready:true,admin:true};receiveSharedSettings('+JSON.stringify({...shared.settings,plansGrid:futureView.plansGrid,payroll:futureView})+');');
  real.run('activeYear=2026;activeMonths=new Set([12]);activeYears.clear();selectedMops=new Set(allMops);render();');
  const entries=real.json('salaryManagers.map(r=>({name:r.name,zp:r.zp,bd:r.bd,days:r.calculation.effectiveDays,window:r.conv.perMonth.length}))');
  assert.equal(entries.find(r=>r.name===leader).zp,null);assert.equal(entries.find(r=>r.name===names[2]).zp,null);
  const employee=entries.find(r=>r.name===names[1]);
  assert.equal(employee.days,16);assert.equal(employee.window,1);
  assert.equal(employee.bd.find(b=>b.label==='KPI (сделки)').amount,82000);
  assert.equal(employee.bd.find(b=>b.label==='Оклад').amount,Math.round(40500/31*16));
  assert.equal(real.run('capture.totalZP'),futureView.department[key].actual);
  console.log('Окно планов: возврат к шаблону, мгновенный ФОТ, копирование вперёд и с прошлого месяца, отдельный черновик каждого месяца и права проверены.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
