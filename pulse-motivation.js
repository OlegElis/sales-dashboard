(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./pulse-plans'),require('./pulse-payroll'));
  else root.PulseMotivation=factory(root.PulsePlans,root.PulsePayroll);
})(typeof window==='undefined'?globalThis:window,function(Plans,Payroll){
  'use strict';
  const {defaults}=Payroll, firstSalesMonth='2026-12';
  const targetLabels={deals:'Сделки, шт.',avgCheck:'Средний чек, ₽',conv1:'Конверсия OFBFL, %',conv24:'Конверсия AG/R/OP, %'};
  const baseTargets=Object.freeze({deals:16,avgCheck:225000,conv1:25,conv24:65});
  const labels={
    salary:'Оклад', seniorityRate:'Надбавка за год', seniorityFrom:'Минимальный стаж, лет',yearDays:'Продолжительность года для стажа, дней',
    dealBase:'База за сделки',dealBelow:'Шаг ниже цели по сделкам',dealAbove:'Шаг выше цели по сделкам',dealFloor:'Минимум KPI сделок',dealAtZero:'KPI при нуле сделок',dealWarnGap:'Отставание по сделкам для красной подсветки',
    conv1Base:'База OFBFL',conv1Threshold:'Порог OFBFL, %',conv1Below:'Шаг ниже цели OFBFL',conv1Above:'Шаг выше цели OFBFL',conv1Floor:'Минимум премии OFBFL',
    conv24Base:'База AG/R/OP',conv24Threshold:'Порог AG/R/OP, %',conv24Below:'Шаг ниже цели AG/R/OP',conv24Above:'Шаг выше цели AG/R/OP',conv24Floor:'Минимум премии AG/R/OP',
    conv1UnderThreshold:'Выплата OFBFL ниже порога, ₽',conv24UnderThreshold:'Выплата AG/R/OP ниже порога, ₽',checkUnderThreshold:'Выплата за чек ниже порога, ₽',
    checkBase:'База за средний чек',checkThreshold:'Порог среднего чека, ₽',checkBelow:'Шаг ниже целевого чека',checkAbove:'Шаг выше целевого чека',checkStep:'Размер шага среднего чека, ₽',
    minDealsPayroll:'Минимум сделок для начисления',minDealsPremium:'Минимум сделок для конверсий и чека',conversionMonths:'Окно конверсии, месяцев',totalFloor:'Минимум итоговой ЗП',fallbackDeals:'Норма сделок без раскладки',
    prorateSalary:'Оклад по дням',prorateSeniority:'Стаж по дням',prorateDeals:'Сделки по дням',prorateConv1:'OFBFL по дням',prorateConv24:'AG/R/OP по дням',prorateCheck:'Чек по дням'
  };
  function month(historicalGoals=null){return {template:{...defaults},personal:Object.create(null),historicalGoals:historicalGoals&&{...historicalGoals}};}
  function validField(k,v){
    if(!Object.hasOwn(defaults,k))return false;
    if(typeof defaults[k]==='boolean')return typeof v==='boolean';
    if(!Number.isFinite(v)||v<0||v>1e9)return false;
    if(k==='yearDays')return v>=1&&v<=400;
    if(!Number.isSafeInteger(v))return false;
    if(k==='conversionMonths')return v>=1&&v<=120;
    if(k==='checkStep')return v>=1;
    return true;
  }
  function validate(m){
    if(!m||!m.template||!m.personal||Array.isArray(m.personal))throw Error('Некорректные условия мотивации.');
    for(const k of Object.keys(defaults))if(!Object.hasOwn(m.template,k))throw Error('Не задан параметр '+labels[k]);
    function fields(o){for(const [k,v] of Object.entries(o))if(!validField(k,v))throw Error('Проверьте параметр «'+(labels[k]||k)+'».');}
    fields(m.template);
    for(const [name,p] of Object.entries(m.personal)){
      if(!Plans.safeName(name)||['Шаблон','Отдел'].includes(name)||!p||typeof p!=='object'||Array.isArray(p))throw Error('Некорректные личные условия.');
      if(Object.hasOwn(p,'fallbackDeals'))throw Error('Норма сделок без раскладки задаётся в шаблоне отдела.');
      fields(p);
    }
    if(m.historicalGoals!=null){
      const g=m.historicalGoals;
      if(Object.keys(g).length!==4||!['deals','avgCheck','conv1','conv24'].every(k=>Number.isSafeInteger(g[k])&&g[k]>=(k.startsWith('conv')?0:1)))throw Error('Проверьте исторические цели ЗП.');
    }
    return m;
  }
  function effective(m,name){return {...m.template,...m.personal[name]};}
  function sharedMonth(targets=baseTargets){return {template:{...defaults,...targets},personal:Object.create(null)};}
  function validSharedField(k,v){
    if(!Object.hasOwn(targetLabels,k))return k!=='fallbackDeals'&&validField(k,v);
    return Number.isSafeInteger(v)&&(k.startsWith('conv')?v>=0&&v<=100:v>=1&&v<=1e9);
  }
  // The original four department rows are also the salary targets of the shared monthly template.
  function decodeShared(rows,monthlyTargets={}){
    const result=Object.create(null),seen=new Set(),targetCounts=new Map();
    const byName=new Map(Object.entries({...labels,...targetLabels}).map(([k,label])=>[label,k]));
    for(const [key,person,label,raw] of rows){
      const id=JSON.stringify([key,person,label]);
      if(seen.has(id)||!Plans.period.test(key)||!Plans.safeName(person))throw Error('Некорректная или повторная строка параметров ЗП за '+key);
      seen.add(id);
      const m=result[key]??=sharedMonth(monthlyTargets[key]);
      const personal=person!=='Отдел'&&person!=='Шаблон';
      const dest=personal?(m.personal[person]??={}):m.template;
      if(personal&&label==='Личные условия'&&raw==='Да')continue;
      const field=byName.get(label),target=Object.hasOwn(targetLabels,field);
      if(!field||!personal&&target!==(person==='Отдел'))throw Error('Неизвестный показатель листа «Параметры ЗП»: '+label);
      const value=typeof defaults[field]==='boolean'?(raw==='Да'?true:raw==='Нет'?false:null):Number(raw);
      if(!validSharedField(field,value))throw Error('Некорректное значение в «Параметрах ЗП» за '+key+' · '+label);
      dest[field]=value;
      if(person==='Отдел')targetCounts.set(key,(targetCounts.get(key)||0)+1);
    }
    if([...targetCounts.values()].some(n=>n!==4))throw Error('В каждом месяце листа «Параметры ЗП» нужны четыре корректных параметра.');
    return result;
  }
  function sharedRows(key,m){
    const rows=[];
    function add(person,field,v){
      if(!validSharedField(field,v))throw Error('Проверьте параметр '+field+' за '+key);
      rows.push([key,person,targetLabels[field]||labels[field],typeof v==='boolean'?(v?'Да':'Нет'):v]);
    }
    for(const k of Object.keys(targetLabels))add('Отдел',k,m.template[k]);
    for(const k of Object.keys(defaults))if(m.template[k]!==defaults[k])add('Шаблон',k,m.template[k]);
    for(const [name,fields] of Object.entries(m.personal).sort()){
      if(!Plans.safeName(name)||name==='Отдел'||name==='Шаблон')throw Error('Некорректное имя сотрудника.');
      rows.push([key,name,'Личные условия','Да']);
      for(const [k,v] of Object.entries(fields))add(name,k,v);
    }
    return rows;
  }
  function rulesForCopy(source,destination){
    const result=Plans.copy(source);result.historicalGoals=destination?.historicalGoals?{...destination.historicalGoals}:null;return result;
  }
  function goals(sales,m,name,included,department){
    if(!included)return null;
    if(Object.hasOwn(m.template,'avgCheck')){
      const rules=effective(m,name);
      return Object.fromEntries(Object.keys(targetLabels).map(k=>[k,rules[k]]));
    }
    if(m.historicalGoals)return {...m.historicalGoals};
    const own=Plans.personal(sales,name);
    if(!own&&sales.mode==='department'&&sales.archive){
      const {avgCheck,conv1,conv24}=sales.archive.plan;
      return {deals:m.template.fallbackDeals,avgCheck,conv1,conv24};
    }
    const p=own||(sales.mode==='department'?department?.plan||sales.department:null);
    if(!p)return null;
    const totals=Plans.sum(p);
    return {deals:own?totals.deals:m.template.fallbackDeals,avgCheck:totals.avgCheck,conv1:p.conv1,conv24:p.conv24};
  }
  function complete(g){return !!g&&['deals','avgCheck','conv1','conv24'].every(k=>Number.isFinite(g[k])&&g[k]>=0);}
  function dateParts(key){const [y,m]=key.split('-').map(Number);return {y,m,length:new Date(Date.UTC(y,m,0)).getUTCDate()};}
  function hireDate(value){
    if(!value)return null;
    const match=String(value).match(/^(\d\d)\.(\d\d)\.(\d{4})$/);
    if(!match)return null;
    return new Date(Date.UTC(+match[3],+match[2]-1,+match[1]));
  }
  function estimate(key,sales,m,name,included,start,department,percent=100){
    if(!included)return null;
    const g=goals(sales,m,name,included,department),rules=effective(m,name);
    if(!g||g.deals==null)return null;
    const deals=Math.round(g.deals*percent/100);
    if(deals<rules.minDealsPayroll)return 0;
    if(!complete(g))return null;
    const {y,m:mo,length}=dateParts(key),end=new Date(Date.UTC(y,mo-1,length));
    const hire=hireDate(start);if(hire&&hire>end)return 0;
    const days=hire&&hire.getUTCFullYear()===y&&hire.getUTCMonth()===mo-1?length-hire.getUTCDate()+1:length;
    const t=hire?Payroll.tenure(hire,end,days,length,rules):{bonus:0,years:0,daysToNext:null};
    return Payroll.calculate(deals,deals*g.avgCheck,g.conv1,g.conv24,days,length,t.bonus,t.years,t.daysToNext,start,null,g,rules).zp;
  }
  function departmentForecast(key,sales,m,names,startDates,department){
    const values=names.map(n=>estimate(key,sales,m,n,true,startDates[n],department));
    const total=values.some(v=>v===null)?null:values.reduce((a,b)=>a+b,0);
    return {total,share:total!==null&&department.amount>0?100*total/department.amount:null,
      perDeal:total!==null&&department.deals>0?total/department.deals:null};
  }
  function encode(months){
    const rows=[];
    for(const [key,m] of Object.entries(months).sort()){
      if(!Plans.period.test(key))throw Error('Некорректный месяц мотивации.');
      validate(m);
      function add(to,params){for(const [k,v] of Object.entries(params))rows.push([key,to,labels[k],typeof v==='boolean'?(v?'Да':'Нет'):v]);}
      add('Шаблон',m.template);
      for(const [name,p] of Object.entries(m.personal).sort()){
        rows.push([key,name,'Личные условия','Да']);add(name,p);
      }
      if(m.historicalGoals)for(const [k,v] of Object.entries(m.historicalGoals))rows.push([key,'Шаблон','Архивная цель · '+k,v]);
    }
    return rows;
  }
  const byLabel=Object.fromEntries(Object.entries(labels).map(([k,label])=>[label,k]));
  function decode(rows){
    const months=Object.create(null),seen=new Set();
    for(const [key,name,label,value] of rows){
      const id=JSON.stringify([key,name,label]);
      if(seen.has(id)||!Plans.period.test(key)||!Plans.safeName(name)||name==='Отдел')throw Error('Некорректная или повторная строка мотивации.');
      seen.add(id);
      const m=months[key]??=month(),personal=name!=='Шаблон',p=personal?(m.personal[name]??={}):m.template;
      if(personal&&label==='Личные условия'&&value==='Да')continue;
      if(!personal&&typeof label==='string'&&label.startsWith('Архивная цель · ')){
        const k=label.slice('Архивная цель · '.length);
        if(!['deals','avgCheck','conv1','conv24'].includes(k))throw Error('Неизвестная историческая цель.');
        (m.historicalGoals??={})[k]=Number(value);continue;
      }
      const field=byLabel[label];if(!field)throw Error('Неизвестный параметр мотивации.');
      p[field]=typeof defaults[field]==='boolean'?(value==='Да'?true:value==='Нет'?false:null):Number(value);
    }
    Object.values(months).forEach(validate);return months;
  }
  return {labels,defaults,firstSalesMonth,month,validField,validate,effective,rulesForCopy,goals,complete,estimate,departmentForecast,encode,decode,
    targetLabels,baseTargets,sharedMonth,validSharedField,decodeShared,sharedRows};
});
