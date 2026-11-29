// Monthly sales targets. Amounts at the UI boundary are in thousands of rubles.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PulsePlans=api;
})(typeof window==='undefined'?globalThis:window,function(){
  'use strict';
  const BFL='БФЛ',DEPT='Отдел',TEMPLATE='Шаблон';
  const modes={department:'Отделу',managers:'По менеджерам'};
  const metrics={collection:'Сбор, тыс. ₽',conv1:'Конверсия OFBFL, %',conv24:'Конверсия AG/R/OP, %'};
  const conversions=['conv1','conv24'];
  const actualLabels=Object.fromEntries(conversions.map(k=>['Факт отдела · '+metrics[k],k]));
  const fields={total:'Всего, шт.',separate:'Отдельно, шт.',check:'Чек, тыс. ₽'};
  const period=/^\d{4}-(0[1-9]|1[0-2])$/;
  const copy=value=>JSON.parse(JSON.stringify(value));
  function demand(ok,message){if(!ok)throw Error(message);}
  const dict=()=>Object.create(null);
  function safeName(s){return typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=200&&!['__proto__','constructor','prototype'].includes(s);}
  const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=1e9;
  function line(){return {total:0,separate:0,check:0};}
  function blank(){return {products:{[BFL]:line()},collection:null,conv1:null,conv24:null};}
  function month(){return {mode:'department',department:blank(),template:blank(),members:dict()};}
  // Plan prices and collections are in thousands of rubles. Round the line total once,
  // so importing a recurring average (for example, three contracts for 179,000 ₽) is lossless.
  const minorPerThousand=100000;
  const collectionMinor=value=>Math.round(value*minorPerThousand);
  const lineMinor=r=>Math.round(r.separate*r.check*minorPerThousand);
  function checkPlan(p){
    demand(p?.products&&Object.hasOwn(p.products,BFL),'В плане должен быть БФЛ.');
    for(const [name,r] of Object.entries(p.products)){
      demand(safeName(name)&&r&&count(r.total)&&count(r.separate),'Количество товара должно быть целым и неотрицательным.');
      demand(r.separate<=r.total,'«Отдельно» превышает «Всего» для товара «'+name+'».');
      demand(name!==BFL||r.separate===r.total,'Для БФЛ «Отдельно» должно совпадать с «Всего».');
      demand(Number.isFinite(r.check)&&r.check>=0&&r.check<=1e7,'Проверьте чек отдельного договора в тысячах рублей.');
    }
    demand(p.collection===null||Number.isFinite(p.collection)&&p.collection>=0&&p.collection<=1e9&&collectionMinor(p.collection)/minorPerThousand===p.collection,'Сбор задаётся в тысячах рублей с точностью до копейки.');
    for(const key of conversions)demand(validConversion(p[key]),'Конверсия должна быть неотрицательной.');
    sum(p);
    return p;
  }
  function validConversion(value){return value===null||Number.isFinite(value)&&value>=0;}
  function sum(p){
    let deals=0,minor=0;
    for(const r of Object.values(p.products)){deals+=r.separate;minor+=lineMinor(r);}
    demand(Number.isSafeInteger(minor),'Сумма плана слишком велика.');
    const amount=minor/100;
    return {deals,amount,avgCheck:deals?amount/deals:null};
  }
  function participates(m,name){return m.members[name]?.included??!/^Кривчикова(?:\s|$)/i.test(name);}
  function personal(m,name){
    if(!participates(m,name))return null;
    return m.mode==='managers'?(m.members[name]?.personal||m.template):(m.members[name]?.allocated||null);
  }
  function aggregate(plans){
    const out=blank(),turnover=dict();
    for(const p of plans){
      for(const [name,r] of Object.entries(p.products)){
        const dst=out.products[name]??=line();dst.total+=r.total;dst.separate+=r.separate;
        turnover[name]=(turnover[name]||0)+lineMinor(r);
      }
    }
    for(const [n,r] of Object.entries(out.products))r.check=r.separate?turnover[n]/r.separate/minorPerThousand:0;
    const withCollection=plans.filter(p=>p.collection!==null);
    out.collection=withCollection.length?withCollection.reduce((a,p)=>a+collectionMinor(p.collection),0)/minorPerThousand:null;
    for(const k of conversions){
      const withTarget=plans.filter(p=>p[k]!==null);
      if(!withTarget.length)continue;
      const weights=withTarget.map(p=>sum(p).deals),total=weights.reduce((a,b)=>a+b,0);
      out[k]=withTarget.reduce((a,p,i)=>a+p[k]*(total?weights[i]:1),0)/(total||withTarget.length);
    }
    return out;
  }
  function department(m,names){
    if(m.mode==='department')return {...sum(m.department),plan:m.department};
    const plans=names.map(n=>personal(m,n)).filter(Boolean),p=aggregate(plans);
    // Department actuals use all meetings and contracts for each channel, including unassigned meetings.
    Object.assign(p,m.factConversions);
    const amount=plans.reduce((a,v)=>a+Math.round(sum(v).amount*100),0)/100,deals=plans.reduce((a,v)=>a+sum(v).deals,0);
    return {deals,amount,avgCheck:deals?amount/deals:null,plan:p};
  }
  // Largest remainders. Equal weights when history has no sales of this item.
  function apportion(n,weights){
    demand(Number.isSafeInteger(n)&&n>=0&&weights.every(w=>Number.isFinite(w)&&w>=0),'Некорректные значения для раскладки.');
    if(!weights.length){demand(n===0,'Выберите хотя бы одного менеджера.');return [];}
    const total=weights.reduce((a,b)=>a+b,0),exact=weights.map(w=>total?n*(w/total):n/weights.length);
    const shares=exact.map(Math.floor),order=exact.map((x,i)=>i).sort((a,b)=>(exact[b]-shares[b])-(exact[a]-shares[a])||a-b);
    const rest=n-shares.reduce((a,b)=>a+b,0);
    for(let i=0;i<rest;i++)shares[order[i]]++;
    return shares;
  }
  function apportionWithin(n,weights,capacities){
    const shares=capacities.map(()=>0);
    while(n>0){
      const available=capacities.map((_,i)=>i).filter(i=>shares[i]<capacities[i]);
      demand(available.length,'Не хватает места для отдельных договоров.');
      const parts=apportion(n,available.map(i=>weights[i]));
      available.forEach((i,j)=>{const value=Math.min(parts[j],capacities[i]-shares[i]);shares[i]+=value;n-=value;});
    }
    return shares;
  }
  function allocate(m,names,weight=()=>1,remainder=false){
    const included=names.filter(n=>participates(m,n)),chosen=included.filter(n=>!remainder||!m.members[n]?.allocated);
    demand(chosen.length,'Нет менеджеров для раскладки.');
    const retained=remainder?included.map(n=>m.members[n]?.allocated).filter(Boolean):[];
    const used=aggregate(retained),drafts=chosen.map(()=>({...blank(),conv1:m.department.conv1,conv24:m.department.conv24}));
    for(const n of Object.keys(used.products))demand(m.department.products[n]||!used.products[n].total,'Личный план содержит товар вне плана отдела.');
    for(const [n,r] of Object.entries(m.department.products)){
      const prior=used.products[n]||line(),alone=r.separate-prior.separate,inside=r.total-r.separate-prior.total+prior.separate;
      demand(alone>=0&&inside>=0,'Распределено больше плана по товару «'+n+'». Исправьте личные планы.');
      const totals=apportion(alone+inside,chosen.map(name=>weight(name,n,'total')));
      const separate=alone===alone+inside?totals:apportionWithin(alone,chosen.map(name=>weight(name,n,'separate')),totals);
      drafts.forEach((p,i)=>{p.products[n]={total:totals[i],separate:separate[i],check:r.check};});
    }
    if(m.department.collection!==null){
      const left=collectionMinor(m.department.collection)-retained.reduce((a,p)=>a+collectionMinor(p.collection??0),0);
      demand(left>=0,'Распределено больше плана сбора.');
      // Keep whole thousands for ordinary plans. An imported fractional balance
      // uses whole rubles, or kopecks when the balance itself includes kopecks.
      const unit=left%minorPerThousand===0?minorPerThousand:left%100===0?100:1;
      apportion(left/unit,chosen.map(n=>weight(n,null,'collection'))).forEach((v,i)=>{drafts[i].collection=v*unit/minorPerThousand;});
    }
    chosen.forEach((n,i)=>{(m.members[n]??={}).allocated=drafts[i];});
  }
  function validate(m){
    demand(Object.hasOwn(modes,m.mode),'Неизвестный режим месяца.');checkPlan(m.department);checkPlan(m.template);
    for(const [key,value] of Object.entries(m.factConversions||{}))demand(conversions.includes(key)&&validConversion(value),'Проверьте конверсию отдела.');
    for(const [name,v] of Object.entries(m.members)){
      demand(safeName(name)&&![DEPT,TEMPLATE].includes(name)&&v&&typeof v==='object','Неверное имя менеджера.');
      demand(v.included===undefined||typeof v.included==='boolean','Проверьте участие менеджера.');
      for(const k of ['personal','allocated'])if(v[k])checkPlan(v[k]);
    }
    return m;
  }
  const oldFields={total:'Сделки отдела, шт.',deals:'Сделки менеджера, шт.',avgCheck:'Средний чек, ₽',conv1:'Конверсия OFBFL, %',conv24:'Конверсия AG/R/OP, %'};
  function migrate(settings){
    const result=dict(),keys=new Set([...Object.keys(settings.planMonths||{}),...Object.keys(settings.productPlans||{})]);
    for(let y=2021;y<=2026;y++)for(let m=1;m<=12;m++){
      const k=y+'-'+String(m).padStart(2,'0');if(k<='2026-11')keys.add(k);
    }
    for(const k of keys){
      const entry=month();entry.archive={plan:{...settings.planDefault,...settings.planMonths[k]},defaults:{...settings.planDefault},products:{...settings.productPlans?.[k]}};
      result[k]=entry;
    }
    return result;
  }
  function encode(months){
    const rows=[];
    for(const [key,m] of Object.entries(months).sort()){
      demand(period.test(key),'Месяц должен быть в формате ГГГГ-ММ.');validate(m);
      if(m.archive){
        rows.push([key,DEPT,'Режим месяца','Архив']);
        for(const [field,label] of Object.entries(oldFields)){
          rows.push([key,DEPT,'Архив · '+label,m.archive.plan[field]]);
          rows.push([key,DEPT,'По умолчанию · '+label,m.archive.defaults[field]]);
        }
        for(const [n,qty] of Object.entries(m.archive.products))rows.push([key,DEPT,'Архив товара · '+n,qty]);
      }else{
        rows.push([key,DEPT,'Режим месяца',modes[m.mode]]);
        write(DEPT,m.department);write(TEMPLATE,m.template);
        for(const [label,k] of Object.entries(actualLabels))if(Object.hasOwn(m.factConversions||{},k))rows.push([key,DEPT,label,m.factConversions[k]??'Нет данных']);
      }
      function write(to,p,prefix=''){
        for(const [n,r] of Object.entries(p.products))for(const [k,label] of Object.entries(fields))rows.push([key,to,prefix+n+' | '+label,r[k]]);
        for(const [k,label] of Object.entries(metrics))if(p[k]!==null)rows.push([key,to,prefix+label,p[k]]);
      }
      for(const [n,v] of Object.entries(m.members).sort()){
        rows.push([key,n,'В плане',v.included===undefined?'По активности':v.included?'Да':'Нет']);
        if(v.allocated)write(n,v.allocated,'Раскладка · ');
        if(v.personal)write(n,v.personal,'Личный · ');
      }
    }
    return rows;
  }
  function decode(rows){
    const months=dict(),seen=new Set();
    for(const [key,to,label,value] of rows){
      demand(period.test(key)&&safeName(to)&&typeof label==='string','Некорректная строка листа «Планы».');
      const id=JSON.stringify([key,to,label]);demand(!seen.has(id),'Повтор строки плана.');seen.add(id);
      const m=months[key]??=month(),person=to===DEPT||to===TEMPLATE?null:(m.members[to]??={});
      if(to===DEPT&&(label.startsWith('Архив · ')||label.startsWith('По умолчанию · ')||label.startsWith('Архив товара · ')||label==='Режим месяца'&&value==='Архив')){
        const archive=m.archive??={plan:{},defaults:{},products:dict()};
        if(label==='Режим месяца')continue;
        const num=Number(value);demand(count(num),'Неверное значение исторического плана.');
        const suffix=label.slice(label.indexOf(' · ')+3);
        if(label.startsWith('Архив товара · ')){demand(safeName(suffix),'Неизвестный товар.');archive.products[suffix]=num;continue;}
        const k=Object.keys(oldFields).find(f=>oldFields[f]===suffix);demand(k,'Неизвестный исторический показатель.');
        archive[label.startsWith('Архив · ')?'plan':'defaults'][k]=num;continue;
      }
      if(to===DEPT&&label==='Режим месяца'){m.mode=Object.keys(modes).find(k=>modes[k]===value);continue;}
      if(to===DEPT&&Object.hasOwn(actualLabels,label)){
        (m.factConversions??={})[actualLabels[label]]=value==='Нет данных'?null:Number(String(value).replace(',','.'));continue;
      }
      if(person&&label==='В плане'){demand(['Да','Нет','По активности'].includes(value),'Проверьте участие менеджера.');if(value!=='По активности')person.included=value==='Да';continue;}
      let p=to===DEPT?m.department:m.template,metric=label;
      if(person){
        const type=label.startsWith('Раскладка · ')?'allocated':label.startsWith('Личный · ')?'personal':null;
        demand(type,'Не указан тип личного плана.');p=person[type]??=blank();metric=label.slice(label.indexOf(' · ')+3);
      }
      const val=typeof value==='number'?value:Number(String(value).replace(',','.'));demand(Number.isFinite(val),'Некорректное число в плане.');
      const mk=Object.keys(metrics).find(k=>metrics[k]===metric);
      if(mk){p[mk]=val;continue;}
      const split=metric.lastIndexOf(' | '),n=metric.slice(0,split),k=Object.keys(fields).find(f=>fields[f]===metric.slice(split+3));
      demand(split>0&&safeName(n)&&k,'Неизвестный показатель «'+metric+'».');(p.products[n]??=line())[k]=val;
    }
    for(const m of Object.values(months)){
      validate(m);if(m.archive)for(const k of Object.keys(oldFields))demand(count(m.archive.plan[k])&&count(m.archive.defaults[k]),'Неполный архив плана.');
    }
    return months;
  }
  return {BFL,DEPT,TEMPLATE,migrate,modes,metrics,fields,period,copy,blank,month,line,sum,safeName,checkPlan,validate,participates,personal,aggregate,department,apportion,allocate,encode,decode};
});
