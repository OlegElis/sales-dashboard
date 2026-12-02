'use strict';
process.env.TZ='Asia/Novosibirsk';
const fs=require('node:fs'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {dashboard}=require('./dashboard_fixture'),Sheets=require('../pulse-sheets'),Store=require('../pulse-plan-store'),M=require('../pulse-motivation');
const {migrateShared}=require('../tools/migrate_motivation');

async function main(){
  const dir='out/motivation-20261130',controls=JSON.parse(fs.readFileSync(dir+'/controls.json')),feed=JSON.parse(fs.readFileSync(dir+'/feed.json'));
  const settings=Sheets.parseSettings(controls.settings),stamp='2026-11-30T19:41:45+07:00';
  const baseRows=Store.records(controls.salary),plans=Store.records(controls.sales),common={...settings,plansGrid:plans,salaryGrid:baseRows};
  const old=n=>execFileSync('git',['show','e9d3a5c:'+n],{encoding:'utf8'}),read=n=>fs.readFileSync(n,'utf8');
  function open(asset){
    const app=dashboard(asset('dashboard.html'),stamp,{feed,settings,asset});
    app.run('window.PulseAccess={ready:true,admin:true,mode:"google",version:1};receiveSharedSettings('+JSON.stringify(common)+');activeYear=2026;activeYears.clear();activeDay=null;activeMonths=new Set([11]);selectedMops=new Set(allMops);render()');
    return app;
  }
  const oldApp=open(old),app=open(read),{run,json,element}=app;
  const salaries=a=>a.json('capture.managers.map(r=>({name:r.name,total:r.zp,parts:r.bd.map(b=>[b.label,b.amount])})).sort((a,b)=>a.name.localeCompare(b.name,"ru"))');
  const sum=rows=>rows.reduce((n,r)=>n+(r.total||0),0);
  const oldSalaries=salaries(oldApp),initial=salaries(app);
  assert.deepEqual(initial,oldSalaries);assert.equal(sum(initial),959600);
  const beforeRead=json('[salesGrid,salaryGrid,settings.startDates]');
  assert.throws(()=>run('receiveSharedSettings('+JSON.stringify({salaryGrid:baseRows.slice(1)})+')'),/четыре/);
  assert.deepEqual(json('[salesGrid,salaryGrid,settings.startDates]'),beforeRead);
  const migrated=migrateShared(controls.salary);
  assert.deepEqual(migrated,M.decodeShared(baseRows));
  assert.ok(Store.same(baseRows,Object.entries(migrated).flatMap(([k,m])=>M.sharedRows(k,m))));
  assert.throws(()=>M.decodeShared(baseRows.slice(1)),/четыре/);
  assert.throws(()=>M.decodeShared([...baseRows,baseRows[0]]),/повторная/);
  const numericZero=['2026-11','Менеджер А','Шаг ниже цели по сделкам',0];
  const switchOff=['2026-11','Менеджер А','Оклад по дням','Нет'];
  const mixed=M.decodeShared([...baseRows,numericZero,switchOff])['2026-11'];
  assert.equal(M.effective(mixed,'Менеджер А').dealBelow,0);
  assert.equal(M.effective(mixed,'Менеджер А').prorateSalary,false);
  assert.deepEqual(M.decodeShared(M.sharedRows('2026-11',mixed))['2026-11'],mixed);
  const staff=initial.find(r=>r.total>0),name=staff.name;
  run('installPlans();openPlans();');
  const detail=element('plans-detail');detail.querySelector=selector=>selector==='[aria-invalid="true"]'?null:{};
  const press=dataset=>element('plans-dialog').emit('click',{target:{closest:()=>({dataset})}});
  const model=()=>json('editorMotivation()');
  async function change(k,v){
    assert.ok(detail.innerHTML.includes('data-mot-field="'+k+'"'),'Missing field in the editor: '+k);
    const el=element('edit-'+k);el.dataset.motField=k;el.value=String(v);el.validity={badInput:false};
    await detail.emit('input',{target:el});
  }
  const save=()=>element('plans-save').emit('click');
  run('const savedBook={"Планы":salesGrid,"Параметры ЗП":salaryGrid},audit=[];window.PulseAccess.saveConfigs=async changes=>{const out={};for(const c of changes){if(!PulsePlanStore.same(savedBook[c.title],c.base))throw Error("conflict");out[c.title]=c.next;}Object.assign(savedBook,out);audit.push(changes.map(c=>c.title));return out;};');
  await press({planTab:'motivation'});await press({person:name});await press({payMode:'personal'});
  const start=model().template.salary;await change('salary',start+10000);await save();
  const adjusted=salaries(app),alt=adjusted.find(r=>r.name===name);
  assert.notEqual(alt.total,staff.total);assert.deepEqual(adjusted.filter(r=>r.name!==name),initial.filter(r=>r.name!==name));
  assert.deepEqual(json('audit.at(-1)'),[Store.PAY]);assert.deepEqual(json('salesGrid'),plans);
  const fromSaved=Store.records([Store.HEADER,...json('salaryGrid')]);
  assert.deepEqual(migrateShared([Store.HEADER,...fromSaved])['2026-11'].personal[name],{salary:start+10000});
  assert.deepEqual(fromSaved.filter(r=>r[0]!=='2026-11'),baseRows.filter(r=>r[0]!=='2026-11'));
  run('(()=>{const r=salaryManagers.find(r=>r.name==='+JSON.stringify(name)+');openZpModal(r.name,r.zp,r.bd,r.conv,r.d,r.rows)})()');
  const modalAmount=Number(element('zp-total').textContent.replace(/\D/g,''));assert.equal(modalAmount,alt.total);
  await press({resetMotField:'salary'});await save();assert.deepEqual(salaries(app),initial);
  const afterField=salaries(app).find(r=>r.name===name).total;
  const targets={salary:start+10000,dealBase:42000,dealBelow:0,conv1:37,avgCheck:241000,minDealsPremium:2};
  for(const [k,v] of Object.entries(targets))await change(k,v);
  await save();assert.deepEqual(model().personal[name],targets);
  const person=json('salaryManagers.find(r=>r.name==='+JSON.stringify(name)+').calculation');
  assert.equal(person.params.conv1,targets.conv1);assert.equal(person.params.avgCheck,targets.avgCheck);assert.equal(person.rules.dealBelow,0);
  const beforeCopy=model();
  await press({action:'forward'});element('plans-through').value='2026-12';await press({action:'copy-through'});await save();
  assert.ok(json('audit.at(-1)').includes(Store.PAY));
  const december=json('motivationFor("2026-12")');assert.deepEqual(december,beforeCopy);
  assert.deepEqual(json('salesMonths["2026-12"]'),json('salesMonths["2026-11"]'));
  const copied=Object.keys(december.personal[name]).length;
  await press({shift:'1'});await press({person:name});await change('salary',60000);await press({action:'copy-previous'});await save();
  assert.deepEqual(model(),beforeCopy);
  await press({shift:'-1'});await press({person:name});await press({payMode:'template'});await save();
  assert.deepEqual(salaries(app),initial);assert.equal(Object.hasOwn(model().personal,name),false);
  assert.deepEqual(json('motivationFor("2026-12")').personal[name],targets);
  run('planEditor.key="2027-01";planEditor.name="Отдел";renderPlanEditor();');
  await change('salary',49000);
  run('planEditor.drafts["2027-02"]=PulsePlans.month();planEditor.drafts["2027-02"].department.collection=765;planMark("sales","2027-02");');
  const targetSales=json('editMonth("2027-02")');
  run('copyPlanMonth("2027-01","2027-02")');
  assert.deepEqual(json('editMonth("2027-02")'),targetSales,'Copying KPI alone preserves the target sales plan');
  assert.equal(json('editorMotivation("2027-02")').template.salary,49000);
  run('clearPlanEditor()');
  const shared=json('salaryGrid'),writes=run('audit.length');
  run('window.PulseAccess.admin=false;receiveSharedSettings('+JSON.stringify({...settings,ownName:name,salaryGrid:shared,plansGrid:json('salesGrid')})+');openPlans()');
  await press({planTab:'motivation'});assert.equal(run('planEditor.name'),name);assert.equal(element('plans-save').hidden,true);
  await press({payMode:'personal'});await change('salary',1);await save();assert.equal(run('audit.length'),writes);assert.deepEqual(json('salaryGrid'),shared);
  assert.equal(run('canSeeSalary('+JSON.stringify(name)+')'),true);
  const changed=adjusted.filter((r,i)=>r.total!==initial[i].total).length;
  const perManager=initial.map((row,i)=>({number:i+1,before:oldSalaries[i].total,after:row.total,parts:row.parts.length}));
  console.log('KPI_RESULTS '+JSON.stringify({reference:'e9d3a5c',period:'2026-11',oldRows:baseRows.length,oldMonths:Object.keys(migrated).length,managers:initial.length,
    paid:initial.filter(r=>r.total!=null).length,before:sum(oldSalaries),after:sum(initial),changedManagers:changed,personalBefore:staff.total,personalAfter:alt.total,modalAmount,
    personalDelta:alt.total-staff.total,departmentAfter:sum(adjusted),afterField,afterReset:sum(salaries(app)),copyFields:copied,readerWrites:run('audit.length')-writes,perManager}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
