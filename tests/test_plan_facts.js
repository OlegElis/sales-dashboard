'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const P=require('../pulse-plans');
process.env.PULSE_FEED??='out/plans-audit-20261129/feed.json';
const raw=JSON.parse(fs.readFileSync(process.env.PULSE_FEED,'utf8')).rows;
const {dashboard}=require('./dashboard_fixture');
const app=dashboard(fs.readFileSync('dashboard.html','utf8'),'2026-11-29T12:18:11+07:00');
const {run,json,element}=app;
const sourceSettings=fs.readFileSync('out/google-access/settings-source.json','utf8');
const button=data=>element('plans-dialog').emit('click',{target:{closest:()=>({dataset:data})}});
const action=name=>button({action:name});
const detail=element('plans-detail');
detail.querySelector=selector=>selector==='[aria-invalid="true"]'?null:{};
const owner={ready:true,admin:true,version:1,mode:'google'};
const {activeSeller,outsideRoster,inactiveManager,secondInactive,otherActive}=JSON.parse(fs.readFileSync(process.env.PULSE_STAFF_CONTROLS || 'out/cockpit/staff-controls.json', 'utf8')).activity;
function lastDates(name,month){
  const dates={meeting:'',deal:''};
  for(const [kind,,,date,,,person] of raw)if(person===name&&Object.hasOwn(dates,kind)&&date.slice(0,7)<=month&&date>dates[kind])dates[kind]=date;
  return dates;
}
const december='2026-12';

run('receiveSharedSettings('+sourceSettings+');window.PulseAccess='+JSON.stringify(owner)+';installPlans();activeYear=2026;activeMonths=new Set([11]);openPlans()');
const previousSalary=json('capture.managers.map(r=>[r.name,r.zp,r.bd])');
const inPlan=name=>run('planIncluded(planEditor.key,editMonth(),'+JSON.stringify(name)+')');
const plan=()=>json('editMonth()');
async function toggle(included){
  await detail.emit('change',{target:{hasAttribute:n=>n==='data-participates',checked:included}});
}

(async()=>{
  assert.match(detail.innerHTML,/План по умолчанию \(как раньше\)/);
  run("planNavigate('2026-10')");assert.match(detail.innerHTML,/Архивный план/);
  run("planNavigate('2027-02')");assert.match(detail.innerHTML,/План по умолчанию \(как раньше\)/);
  assert.equal(run('planEditor.dirty.size'),0,'Viewing defaults does not create a saved plan');
  await action('fill-facts');assert.match(element('plans-error').textContent,/ещё нет факта/);
  assert.equal(run('planEditor.dirty.size'),0,'Unavailable months preserve the entire draft');

  run("planNavigate('2026-12')");
  assert.match(detail.innerHTML,/План по умолчанию \(как раньше\)/);
  const list=element('plans-list').innerHTML;
  const [surname,...givenNames]=inactiveManager.split(/\s+/);
  const shortName=surname+' '+givenNames.map(part=>part[0]+'.').join('');
  assert.ok(list.includes('title="'+inactiveManager+'"')&&list.includes('<b>'+shortName+'</b>'));
  assert.ok(!list.includes(outsideRoster),'August is outside the four-month December list');
  for(const name of [outsideRoster,inactiveManager,secondInactive]){
    assert.deepEqual(json('planActivity("2026-12").get('+JSON.stringify(name)+')'),lastDates(name,december));
    assert.equal(inPlan(name),false);
  }
  // A first personal target must coexist with the department default, even after a Sheets round trip.
  await button({person:activeSeller});const untouched=plan();await action('fill-facts');
  const personalMonth=P.decode(P.encode({[december]:plan()}))[december];
  assert.deepEqual(personalMonth.archive.plan,untouched.archive.plan);
  assert.deepEqual(Object.keys(personalMonth.members),[activeSeller]);
  const personalFacts=personalMonth.members[activeSeller].allocated;
  assert.match(detail.innerHTML,/data-field="check"/);assert.match(element('plans-score').innerHTML,/>110</);
  run('const previousDecember=salesMonths["2026-12"];salesMonths["2026-12"]='+JSON.stringify(personalMonth)+';activeMonths=new Set([12]);');
  assert.equal(run('getPlanForMonth(2026,12).total'),untouched.archive.plan.total);
  assert.equal(run('managerSalesPlan('+JSON.stringify(activeSeller)+').deals'),P.sum(personalFacts).deals);
  assert.equal(run('managerSalesPlan('+JSON.stringify(otherActive)+').deals'),untouched.archive.plan.deals);
  assert.equal(run('goodsTarget(["2026-12"],"БФЛ",'+JSON.stringify(activeSeller)+').total'),personalFacts.products.БФЛ.total);
  run('salesMonths["2026-12"]=previousDecember;activeMonths=new Set([11]);');
  await button({person:inactiveManager});
  for(const date of Object.values(lastDates(inactiveManager,december)))assert.ok(detail.innerHTML.includes(date.split('-').reverse().join('.')));
  assert.match(detail.innerHTML,/data-participates type="checkbox"/);
  const defaultFigures=plan().archive.plan;await toggle(true);
  const overridden=P.decode(P.encode({[december]:plan()}))[december];
  assert.equal(overridden.members[inactiveManager].included,true);
  assert.deepEqual(overridden.archive.plan,defaultFigures,'Changing participation preserves old department figures');
  await toggle(false);
  await button({person:'Отдел'});
  // Global selectors, including a manager, day and product, must not narrow source facts.
  run("activeDay=1;activeMop='чужой отбор';segmentFilters.products.add('ВКИ');");
  await action('fill-facts');assert.equal(element('plans-error').textContent,'');
  const m=plan(),p=m.department;
  assert.equal(m.archive,undefined);
  assert.equal(m.members[inactiveManager].included,false);
  assert.equal(m.members[inactiveManager].allocated,undefined);
  assert.ok(element('plans-fact-note').textContent.includes(run("pulseSnapshot.date.split('-').reverse().join('.')")));
  assert.ok(!Object.keys(p.products).some(n=>/депозит/i.test(n)));
  const totals=json("(()=>{const rows=allRows.filter(r=>isPaidRow(r)&&!isTechMop(r[COL.responsible])&&r[COL.datePaid].endsWith('11.2026'));return {count:rows.length,sum:rows.reduce((s,r)=>s+parseSum(r[COL.sum]),0)}})()");
  assert.equal(P.sum(p).deals,totals.count);assert.equal(P.sum(p).amount,totals.sum);
  if(process.env.PULSE_CHECK_NOVEMBER==='1'){
    const control={'БФЛ':[94,94,23337000],'ВКИ':[19,3,179000],'Адвокатский запрет':[32,0,0],'Внесудебное банкротство':[6,6,660000],'Финансово-правовой анализ':[4,4,50000]};
    for(const [name,[total,separate,amount]] of Object.entries(control)){
      const row=p.products[name];assert.deepEqual([row.total,row.separate],[total,separate]);
      assert.equal(Math.round(row.check*100000*separate),amount*100,name+' exact kopecks');
    }
    assert.deepEqual([p.collection,p.conv1,p.conv24],[2491.7,25,52]);
    assert.deepEqual([P.sum(m.members[activeSeller].allocated).deals,P.sum(m.members[activeSeller].allocated).amount],[25,4952000]);
    assert.deepEqual([m.members[activeSeller].allocated.conv1,m.members[activeSeller].allocated.conv24],[33,56]);
  }
  const grid=P.encode({[december]:m});
  assert.deepEqual(P.encode(P.decode(grid)),grid);
  assert.equal(P.sum(P.decode(grid)[december].department).amount,totals.sum);
  assert.ok(grid.some(r=>r[1]===activeSeller&&r[2]==='В плане'&&r[3]==='По активности'));

  await button({person:inactiveManager});assert.equal(element('plans-fill-facts').disabled,true);
  await toggle(true);assert.equal(inPlan(inactiveManager),true);
  const beforeOne=plan();await action('fill-facts');
  assert.deepEqual(plan().department,beforeOne.department);
  assert.deepEqual(plan().members[activeSeller],beforeOne.members[activeSeller]);
  assert.equal(P.sum(plan().members[inactiveManager].allocated).deals,0);
  assert.equal(plan().members[inactiveManager].allocated.conv1,null,'No meetings means no conversion target');
  await toggle(false);assert.equal(inPlan(inactiveManager),false);
  await button({mode:'managers'});await button({person:'Отдел'});
  const previousTemplate=plan().template;
  await action('fill-facts');
  assert.deepEqual(plan().template,previousTemplate,'Department facts must not be replicated as a template for each manager');
  assert.equal(P.sum(plan().members[activeSeller].personal).amount,P.sum(plan().members[activeSeller].allocated).amount);
  assert.equal(run('departmentPlan(planEditor.key,editMonth()).amount'),totals.sum);
  const deptRates={conv1:p.conv1,conv24:p.conv24};
  assert.deepEqual(plan().factConversions,deptRates);
  assert.deepEqual(json('(()=>{const {conv1,conv24}=departmentPlan(planEditor.key,editMonth()).plan;return {conv1,conv24}})()'),deptRates);
  assert.deepEqual(P.decode(P.encode({[december]:plan()}))[december].factConversions,deptRates);
  assert.ok(detail.innerHTML.includes('OFBFL '+p.conv1+'%')&&detail.innerHTML.includes('AG/R/OP '+p.conv24+'%'));
  const editedRate=json('(()=>{const m=PulsePlans.copy(editMonth());useEditedConversions(m,{conv1:25,conv24:52},{conv1:30,conv24:52});return m.factConversions})()');
  assert.deepEqual(editedRate,{conv24:p.conv24});
  assert.ok(!plan().members[inactiveManager].personal);
  const withPeople=plan();
  run('for(const n of planRoster(planEditor.key,editMonth()))(editMonth().members[n]??={}).included=false;');
  const withoutPeople=plan();await action('fill-facts');assert.match(element('plans-error').textContent,/хотя бы одного менеджера/);
  assert.deepEqual(plan(),withoutPeople);
  run('planEditor.drafts[planEditor.key]='+JSON.stringify(withPeople)+';renderPlanEditor();');
  const manual=P.decode(P.encode({[december]:plan()}))[december].members;
  assert.equal(manual[inactiveManager].included,false);
  assert.equal(manual[activeSeller].included,undefined);

  // A prior template/allocation carried forward still admits a manual override.
  run('editMonth().members['+JSON.stringify(outsideRoster)+']={allocated:PulsePlans.blank()};renderPlanEditor();');
  assert.ok(element('plans-list').innerHTML.includes('title="'+outsideRoster+'"'));assert.equal(inPlan(outsideRoster),false);
  await button({person:outsideRoster});await toggle(true);assert.equal(inPlan(outsideRoster),true);
  assert.equal(plan().members[outsideRoster].included,true);

  run("window.PulseAccess.saveConfigs=async changes=>{if(changes.length!==1||changes[0].title!=='Планы')throw Error('Unexpected sheets');return {'Планы':changes[0].next};};activeDay=null;activeMop=null;segmentFilters.products.clear();");
  await element('plans-save').emit('click');
  assert.equal(element('plans-status').textContent,'Сохранено');
  assert.deepEqual(json('capture.managers.map(r=>[r.name,r.zp,r.bd])'),previousSalary);
  run("window.PulseAccess.admin=false;openPlans();planNavigate('2026-12')");
  const locked=plan();await action('fill-facts');assert.deepEqual(plan(),locked);assert.equal(element('plans-footer-actions').hidden,true);

  run(`function event(kind,day,name,amount='0'){
    const r=Array(35).fill('');r._kind=kind;r[COL.responsible]=name;r[COL.direction]='#1';
    r[kind==='deal'?COL.datePaid:COL.dateCreated]=day;
    r[COL.sum]=amount;r._group='БФЛ';r._service='Банкротство';r._products=['Банкротство','Депозит АУ'];return r;
  }
  allRows=[event('meeting','30.09.2026','Сентябрь'),event('meeting','01.10.2026','Октябрь'),
    event('meeting','03.11.2026','Октябрь'),event('deal','10.11.2026','Октябрь','15,01'),event('deal','11.11.2026','Октябрь','20'),
    event('meeting','01.01.2027','Сентябрь'),event('portfolio','02.11.2026','Только портфель')];
  const unpaid=event('deal','','Без даты оплаты');unpaid[COL.dateCreated]='02.11.2026';allRows.push(unpaid);
  pulseSnapshot.collections={owners:{Октябрь:[['2026-10-01',1,1000000],['2026-11-01',1,234567],['2026-11-30',1,999999]]}};
  const emptyPlan=PulsePlans.month();indexPlanEvents();`);
  assert.equal(run("planIncluded('2026-11',emptyPlan,'Сентябрь')"),true);
  assert.equal(run("planIncluded('2026-12',emptyPlan,'Сентябрь')"),false);
  assert.equal(run("planActivity('2026-10').get('Октябрь').meeting"),'2026-10-01');
  assert.equal(run("activeSince(planActivity('2026-10').get('Октябрь'),'2026-10-01')"),true);
  assert.equal(run("planActivity('2026-12').get('Сентябрь').meeting"),'2026-09-30');
  assert.equal(run("planRoster('2026-12',emptyPlan).includes('Только портфель')"),false);
  assert.equal(run("planRoster('2026-12',emptyPlan).includes('Без даты оплаты')"),false);
  const fractional=json("factsForPlan('2026-11',planEventsByMonth.get('2026-11').rows).plan");
  assert.equal(fractional.conv1,200);assert.equal(fractional.conv24,null);
  assert.equal(fractional.collection,2.34567);assert.equal(P.sum(fractional).amount,35.01);
  assert.deepEqual(Object.keys(fractional.products),['БФЛ']);
  const noMeetings=P.month();noMeetings.mode='managers';noMeetings.factConversions={conv1:200,conv24:null};
  assert.deepEqual(P.decode(P.encode({[december]:noMeetings}))[december].factConversions,noMeetings.factConversions);
  run('pulseSnapshot.collections={error:"Сборы не загружены"};');
  assert.equal(run("factsForPlan('2026-11',planEventsByMonth.get('2026-11').rows).plan.collection"),null);
  console.log('Actuals: previous calendar month, exact prices and collection, both modes, selected manager only, archive labels, short names, activity dates, explicit overrides, protected save and unchanged payroll passed');
})().catch(e=>{console.error(e);process.exitCode=1});
