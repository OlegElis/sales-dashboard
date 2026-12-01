'use strict';
const Plans=require('../pulse-plans');
const Pay=require('../pulse-payroll');
const M=require('../pulse-motivation');
const {migrate}=require('../tools/migrate_motivation');
const Store=require('../pulse-plan-store');
const header=['Месяц','Кому','Товар или показатель','Значение'];
const managerExcluded=name=>name==='Кривчикова Мария Ивановна';
const tech=name=>['Павличенко Елизавета Сергеевна','Шелков Александр Сергеевич'].includes(name)||name.startsWith('Гагарина Варвара');
function relative(key,offset){const [year,month]=key.split('-').map(Number);return new Date(Date.UTC(year,month-1+offset,1)).toISOString().slice(0,7);}
function indexFacts(grid){
  const months=new Map(),technical=new Set(),info=grid.find(r=>r[0]==='meta');
  if(!info)throw Error('Нет метаданных среза.');
  for(const [kind,,,,,,name,,,,,,,,technicalFlag] of grid)if(['deal','meeting','portfolio'].includes(kind)&&String(technicalFlag)==='1')technical.add(name);
  for(const row of grid){
    const [kind,,,date,raw,,name,source]=row;
    if(!['deal','meeting'].includes(kind)||!name||date>info[3]||technical.has(name)||tech(name))continue;
    const key=date.slice(0,7),data=months.get(key)||new Map();months.set(key,data);
    const v=data.get(name)||{deals:0,sum:0,c1:0,c24:0,p1:0,p24:0};data.set(name,v);
    if(kind==='deal'){v.deals++;v.sum+=Number(raw)||0;}
    const group=source==='OFB'?'1':['AGB','R','OP'].includes(source)?'24':'';
    if(group)v[(kind==='deal'?'p':'c')+group]++;
  }
  return {months,meetingsFrom:info[17],last:info[3],technical};
}
function namesFor(key,m,facts){
  const names=new Set(Object.keys(m.members));
  for(let back=0;back<=3;back++)for(const n of facts.months.get(relative(key,-back))?.keys()||[])names.add(n);
  return [...names].filter(n=>n!=='Не указан'&&!tech(n)&&!facts.technical.has(n)).sort((a,b)=>a.localeCompare(b,'ru'));
}
function participates(key,m,n,facts){
  if(m.members[n]?.included!==undefined)return m.members[n].included;
  if(!Plans.participates(m,n))return false;
  return [0,-1,-2].some(delta=>facts.months.get(relative(key,delta))?.has(n));
}
function actual(key,sales,m,n,included,dept,facts,startDates,now){
  const fact=facts.months.get(key)?.get(n),rules=M.effective(m,n);
  if(!fact||managerExcluded(n)||!m.historicalGoals&&!included||fact.deals<rules.minDealsPayroll)return 0;
  const goals=M.goals(sales,m,n,!!m.historicalGoals||included,dept);
  if(!M.complete(goals))return null;
  const counts={c1:0,c24:0,p1:0,p24:0};
  for(let i=0;i<rules.conversionMonths;i++){
    const k=relative(key,-i);if(k+'-01'<facts.meetingsFrom)return null;
    const monthly=facts.months.get(k)?.get(n);
    if(monthly)for(const field of Object.keys(counts))counts[field]+=monthly[field];
  }
  const [y,mo]=key.split('-').map(Number),totalDays=new Date(y,mo,0).getDate();
  const current=now.getFullYear()===y&&now.getMonth()+1===mo;
  const endDay=current?now.getDate():totalDays;
  const [day,month,year]=String(startDates[n]||'').split('.').map(Number);
  const days=year===y&&month===mo?Math.max(0,endDay-day+1):endDay;
  const tenure=year?Pay.tenure(new Date(year,month-1,day),now,days,totalDays,rules):{bonus:0,years:0,daysToNext:null};
  const conv=(p,c)=>c?Math.round(p/c*100):null;
  return Pay.calculate(fact.deals,fact.sum,conv(counts.p1,counts.c1),conv(counts.p24,counts.c24),
    days,totalDays,tenure.bonus,tenure.years,tenure.daysToNext,startDates[n],counts,goals,rules).zp;
}
function readModels(tables,shared){
  const active=tables.managed;
  const privateSales=Store.records(tables.sales),privatePay=Store.records(tables.motivation);
  function overlay(base,rows){
    const byKey=new Map();
    for(const row of [...base,...rows])byKey.set(JSON.stringify(row.slice(0,3)),row);
    return [...byKey.values()];
  }
  const salesRows=active?privateSales:overlay(Store.records(shared.sales),privateSales);
  const sales={...Plans.migrate(shared.settings),...Plans.decode(salesRows)};
  const motivation=active?M.decode(privatePay):M.decode(overlay(M.encode(migrate(shared.salary)),privatePay));
  return {sales,motivation};
}
function project(models,shared,actor,version,now=new Date()){
  const plans={},motivation={},department={},facts=shared.facts;
  const keys=new Set([...Object.keys(models.sales),...Object.keys(models.motivation),...facts.months.keys()]);
  const nowMonth=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
  for(let i=0;i<=12;i++)keys.add(relative(nowMonth,i));
  for(const key of keys){
    const saved=models.sales[key],sales=saved||Plans.month(),m=models.motivation[key]||M.month();
    const all=namesFor(key,sales,facts),included=all.filter(n=>participates(key,sales,n,facts));
    let dept=Plans.department(sales,included);
    if(sales.archive){const g=sales.archive.plan;dept={...dept,deals:g.total,amount:g.total*g.avgCheck,avgCheck:g.avgCheck};}
    const eligible=included.filter(n=>!managerExcluded(n));
    const forecast=M.departmentForecast(key,sales,m,eligible,shared.settings.startDates,dept);
    const amounts=[...(facts.months.get(key)?.keys()||[])].map(n=>actual(key,sales,m,n,included.includes(n),dept,facts,shared.settings.startDates,now));
    department[key]={sales:dept,forecast,personalForecast:eligible.length===1,personalActual:amounts.filter(v=>v>0).length===1,actual:amounts.some(a=>a===null)?null:amounts.reduce((a,b)=>a+b,0)};
    if(saved){plans[key]=actor.owner?saved:{...saved,members:actor.name&&saved.members[actor.name]?{[actor.name]:saved.members[actor.name]}:{}};}
    if(models.motivation[key])motivation[key]=actor.owner?m:{...m,personal:actor.name&&m.personal[actor.name]?{[actor.name]:m.personal[actor.name]}:{}};
  }
  return {version,owner:actor.owner,ownName:actor.name||'',plansGrid:Plans.encode(plans),motivationGrid:M.encode(motivation),department};
}
function applyEdits(models,edits){
  if(!edits||typeof edits!=='object'||!Object.keys(edits).length||Object.keys(edits).length>120)throw Error('Проверьте список изменённых месяцев.');
  const next={sales:{...models.sales},motivation:{...models.motivation}};
  for(const [key,value] of Object.entries(edits)){
    if(!Plans.period.test(key)||!value?.sales||!value.motivation)throw Error('Месяц, план и мотивация обязательны.');
    Plans.validate(value.sales); M.validate(value.motivation);
    const previous=models.motivation[key]?.historicalGoals||null;
    const proposed=value.motivation.historicalGoals||null;
    if(Boolean(previous)!==Boolean(proposed)||previous&&Object.keys(previous).some(k=>previous[k]!==proposed[k]))throw Error('Исторические цели ЗП берутся из листа «Параметры ЗП».');
    next.sales[key]=Plans.decode(Plans.encode({[key]:value.sales}))[key];
    next.motivation[key]=M.decode(M.encode({[key]:value.motivation}))[key];
  }
  return next;
}
function changes(before,after){
  const map=rows=>new Map(rows.map(r=>[JSON.stringify(r.slice(0,3)),r[3]]));
  const old=map(before),next=map(after),diff=[];
  for(const k of new Set([...old.keys(),...next.keys()]))if(old.get(k)!==next.get(k))diff.push([...JSON.parse(k),old.get(k)??'',next.get(k)??'']);
  return diff;
}
module.exports={header,indexFacts,readModels,project,applyEdits,changes};
