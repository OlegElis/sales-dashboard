'use strict';
process.env.TZ='Asia/Novosibirsk';
const assert=require('node:assert/strict'),{createServer}=require('node:http'),{randomUUID}=require('node:crypto');
const P=require('../pulse-plans'),M=require('../pulse-motivation'),Pay=require('../pulse-payroll'),D=require('../payroll-service/domain');
const {handler}=require('../payroll-service/server');
const {fixture,salesMonth,names,ownerEmail,stamp}=require('./motivation_fixture');
const [anna,ivan]=names;
function formulas(){
  const sales=salesMonth(),m=M.month(),dept=P.department(sales,names),g=M.goals(sales,m,ivan,true,dept);
  assert.deepEqual(g,{deals:20,avgCheck:212500,conv1:25,conv24:65});
  const direct=(d,r=Pay.defaults,days=31)=>Pay.calculate(d,d*g.avgCheck,g.conv1,g.conv24,days,31,0,0,null,null,null,g,r);
  for(const [deals,amount] of [[20,72000],[22,82000],[18,63000]])assert.equal(direct(deals).bd.find(b=>b.label==='KPI (сделки)').amount,amount);
  assert.ok(!direct(0).bd.some(b=>b.label.startsWith('Конв.')||b.label==='Ср. чек'));
  assert.equal(direct(0).bd.find(b=>b.label==='KPI (сделки)').amount,0);
  const minimums={...Pay.defaults,conv1UnderThreshold:4000,conv24UnderThreshold:2000,checkUnderThreshold:1000};
  const low=Pay.calculate(1,100000,5,20,15,30,0,0,null,null,null,g,minimums);
  assert.deepEqual(low.bd.slice(-3).map(b=>b.amount),[2000,1000,500]);
  const old=M.effective(m,ivan);m.personal[ivan]={salary:40500};
  assert.deepEqual(M.effective(m,ivan),{...old,salary:40500});assert.equal(M.effective(m,anna).salary,30000);
  for(const percent of [50,100,125]){
    const deals=Math.round(g.deals*percent/100);
    assert.equal(M.estimate('2026-12',sales,m,ivan,true,null,dept,percent),direct(deals,M.effective(m,ivan)).zp);
    assert.equal(M.estimate('2026-12',sales,m,ivan,true,'16.12.2026',dept,percent),direct(deals,M.effective(m,ivan),16).zp);
  }
  const newbie=direct(20,M.effective(m,ivan),16);
  assert.equal(newbie.bd.find(b=>b.label==='Оклад').amount,Math.round(40500/31*16));
  assert.equal(newbie.bd.find(b=>b.label==='KPI (сделки)').amount,72000);
  assert.equal(M.estimate('2026-12',sales,m,ivan,false,null,dept),null);
  assert.deepEqual(Object.keys(M.labels).sort(),Object.keys(Pay.defaults).sort());
  delete m.personal[ivan];assert.deepEqual(M.effective(m,ivan),old);
  sales.mode='department';sales.department=P.copy(sales.template);m.template.fallbackDeals=17;
  assert.deepEqual(M.goals(sales,m,ivan,true,P.department(sales,names)),{deals:17,avgCheck:225000,conv1:25,conv24:65});
  const archived={deals:16,total:48,avgCheck:215000,conv1:24,conv24:63};sales.archive={plan:archived};
  assert.equal(M.goals(sales,m,ivan,true).avgCheck,215000);
  assert.throws(()=>M.validate({...m,personal:{[ivan]:{fallbackDeals:22}}}),/Норма сделок/);
  const past=M.month({deals:14,avgCheck:213000,conv1:20,conv24:60});
  assert.deepEqual(M.goals(sales,past,ivan,true),past.historicalGoals);
  const copied=M.rulesForCopy(m,past);copied.template.salary=50000;
  assert.deepEqual(copied.historicalGoals,past.historicalGoals);assert.equal(m.template.salary,30000);
  assert.throws(()=>M.validate({...m,template:{...m.template,checkStep:0}}));
}
async function storage(){
  const f=await fixture(),origin='http://localhost',server=createServer(handler(f.repo,async t=>f.identity(t),[origin],()=>new Date(stamp)));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const url='http://127.0.0.1:'+server.address().port+'/payroll';
    async function call(actor,payload,expected=200){
      const res=await fetch(url,{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+actor,'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const v=await res.json();assert.equal(res.status,expected,JSON.stringify(v).slice(0,220));return v;
    }
    const read=role=>call(role,{action:'read'});
    const tables=await f.repo.load(),shared=await f.repo.shared(tables),base=D.readModels(tables,shared);
    const initial=await read('owner');assert.equal(initial.version,'initial');assert.equal(base.motivation['2026-10'].historicalGoals.avgCheck,215000);
    const edit=(key,pay)=>({[key]:{sales:base.sales[key],motivation:pay}});
    const save=(expected,edits,id=randomUUID())=>({action:'save',edits,expected,id,confirmBackup:true});
    const changed=P.copy(base.motivation['2026-12']);changed.personal[anna]={salary:42500};changed.personal[ivan]={salary:67891};
    const first=save('initial',edit('2026-12',changed));
    await call('reader',first,403);await call('outsider',{action:'read'},403);
    await call('owner',{...first,confirmBackup:false},409);assert.equal(f.writes(),0);
    const saved=await call('owner',first),again=await call('owner',first);
    assert.equal(f.writes(),1);assert.equal(again.version,saved.version);
    const get=(view,key)=>M.decode(view.motivationGrid)[key];
    assert.equal(get(saved,'2026-12').personal[ivan].salary,67891);
    assert.deepEqual(saved.department['2026-11'],initial.department['2026-11']);
    assert.deepEqual(get(saved,'2026-11'),get(initial,'2026-11'));
    let reader=await read('reader');
    assert.equal(reader.ownName,anna);assert.ok(!JSON.stringify(reader).includes(ivan));assert.ok(!JSON.stringify(reader).includes('67891'));
    assert.deepEqual(reader.department['2026-12'],saved.department['2026-12']);
    assert.equal(get(reader,'2026-12').personal[anna].salary,42500);
    assert.deepEqual(Object.keys(P.decode(reader.plansGrid)['2026-12'].members),[anna]);
    const tabs=f.view().tabs;assert.deepEqual(tabs.map(t=>t.title),['Планы','Планы_до_30.11.2026','Мотивация','Мотивация_до_30.11.2026','История условий']);
    const before=M.decode(tabs[3].rows.slice(1));assert.deepEqual(before['2026-12'].personal,M.month().personal);
    const log=tabs[4].rows;const newSalary=log.find(r=>r[3]===anna&&r[5]==='Оклад');
    assert.deepEqual(newSalary,['2026-11-30 19:41:45 +07:00',ownerEmail,'2026-12',anna,'Мотивация','Оклад','',42500,first.id,30000,42500]);
    const nov=get(saved,'2026-11');nov.template.salary=49000;
    const second=save(saved.version,edit('2026-11',nov));
    const amended=await call('owner',second);
    assert.deepEqual(amended.department['2026-12'],saved.department['2026-12']);
    assert.deepEqual(get(amended,'2026-12'),get(saved,'2026-12'));
    assert.notEqual(amended.department['2026-11'].actual,initial.department['2026-11'].actual);
    const stale=save(saved.version,edit('2026-11',nov));await call('owner',stale,409);
    const invalid=P.copy(nov);invalid.historicalGoals.deals=99;
    await call('owner',save(amended.version,edit('2026-11',invalid)),400);
    const back=get(amended,'2026-12');delete back.personal[anna];
    const reset=await call('owner',save(amended.version,edit('2026-12',back)));
    reader=await read('reader');assert.deepEqual(Object.keys(get(reader,'2026-12').personal),[]);
    const resetLog=f.view().tabs.at(-1).rows.filter(r=>r[3]===anna&&r[5]==='Оклад').at(-1);
    assert.deepEqual(resetLog.slice(6,8),[42500,'']);assert.deepEqual(resetLog.slice(9),[42500,30000]);
    const revision=await f.repo.load(),models=D.readModels(revision,shared),parallel=P.copy(models.motivation['2026-12']);
    parallel.template.dealBase=73000;
    const next=D.applyEdits(models,edit('2026-12',parallel)),actor={email:ownerEmail,owner:true},now=new Date(stamp);
    await f.repo.save(revision,models,next,actor,randomUUID(),now);
    const state=f.view();await assert.rejects(f.repo.save(revision,models,next,actor,randomUUID(),now));
    assert.deepEqual(f.view(),state,'conflicting batch must not change sheets or history');
    assert.notEqual(reset.version,(await f.repo.load()).version);
    const leader='Кривчикова Мария Ивановна',facts=shared.facts.months.get('2026-11'),original=initial.department['2026-11'].actual;
    facts.set(leader,{...facts.get(anna)});
    assert.equal(D.project(base,shared,actor,'initial',now).department['2026-11'].actual,original,'no pay for department head');
    const outside=P.copy(base.sales['2026-12']);outside.members[ivan].included=false;
    const v=D.project({...base,sales:{...base.sales,'2026-12':outside}},shared,actor,'initial',now);
    const dept=P.department(outside,[anna,names[2]]);
    assert.equal(v.department['2026-12'].forecast.total,[anna,names[2]].reduce((t,n)=>t+M.estimate('2026-12',outside,base.motivation['2026-12'],n,true,shared.settings.startDates[n],dept),0));
    console.log('Мотивация, независимость месяцев, права, датированные копии, журнал, повтор и параллельная запись проверены.');
  }finally{await new Promise(resolve=>server.close(resolve));}
}
formulas();storage().catch(e=>{console.error(e);process.exitCode=1;});
