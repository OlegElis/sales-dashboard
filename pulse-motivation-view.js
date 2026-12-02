'use strict';
function editorMotivation(key=planEditor.key){
  return planEditor.motivation[key]??=PulsePlans.copy(motivationFor(key));
}
function forecastInEditor(key,sales,m,person){
  const included=!NO_ZP_MOPS.has(person)&&(!privatePayrollEnabled()||planIncluded(key,sales,person));
  const dept=departmentPlan(key,sales);
  return {included,goals:PulseMotivation.goals(sales,m,person,included,dept),
    salary:percent=>PulseMotivation.estimate(key,sales,m,person,included,settings.startDates[person],dept,percent)};
}
function moneyOrDash(value){return value==null?'–':fmt(value)+' ₽';}
function renderMotivationEditor(sales,names,keepFields){
  const key=planEditor.key,n=planEditor.name,dept=n==='Отдел',m=editorMotivation(),owner=payrollOwner(),writable=editRights();
  const personal=!dept&&Object.hasOwn(m.personal,n),rules=dept?m.template:PulseMotivation.effective(m,n);
  const shared=!privatePayrollEnabled();
  let summary,forecastText;
  if(shared){
    planEl('plans-list').innerHTML=['Отдел',...names].map(person=>{
      const special=Object.hasOwn(m.personal,person);
      return personRow(person,n,special?'own':'inherited',person==='Отдел'?'Шаблон месяца':special?'Личные условия':'По шаблону',special);
    }).join('');
  }else{
    const department=departmentPlan(key,sales);
    if(sales.archive){const p=sales.archive.plan;Object.assign(department,{deals:p.total,amount:p.total*p.avgCheck,avgCheck:p.avgCheck});}
    const eligible=names.filter(s=>planIncluded(key,sales,s)&&!NO_ZP_MOPS.has(s));
    summary=(!owner&&payrollView?.department?.[key]?.forecast)||PulseMotivation.departmentForecast(key,sales,m,eligible,settings.startDates,department);
    const personalForecast=owner?eligible.length===1:payrollView?.department?.[key]?.personalForecast??eligible.length===1;
    forecastText=value=>personalForecast?privateSalary(value):htmlText(value);
    const metrics=[['ФОТ по плану',moneyOrDash(summary.total)],['ФОТ / сумма договоров',summary.share==null?'–':boardNumber(summary.share,1)+'%'],['ФОТ на сделку',moneyOrDash(summary.perDeal)]];
    planEl('plans-score').insertAdjacentHTML('beforeend',metrics.map(([label,v])=>'<div class="plan-pay-score"><small>'+label+'</small><strong>'+forecastText(v)+'</strong></div>').join(''));
    planEl('plans-list').innerHTML=['Отдел',...names].map(s=>{
      if(s==='Отдел')return personRow(s,n,'own',fmt(department.deals)+' сд. · ФОТ '+forecastText(summary.total==null?'–':boardNumber(summary.total/1000,1)+' тыс.'));
      const v=forecastInEditor(key,sales,m,s),pay=v.salary(100),special=Object.hasOwn(m.personal,s);
      return personRow(s,n,special?'own':'inherited',(v.included?(v.goals?.deals??'–')+' сд. · ЗП '+(pay==null?'–':privateSalary(boardNumber(pay/1000,1)+' тыс.')):'вне расчёта'),special);
    }).join('');
  }
  if(planEditor.tab!=='motivation')return;
  const info=dept?null:forecastInEditor(key,sales,m,n),g=info?.goals,canWrite=writable&&(dept||personal);
  const html=htmlText,detail=planEl('plans-detail'),goal=(v,suffix='')=>v==null?'–':boardNumber(v,Number.isInteger(v)?0:1)+suffix;
  const display=v=>typeof v==='boolean'?(v?'Да':'Нет'):v.toLocaleString('ru-RU');
  function sourceLabel(k){return Object.hasOwn(m.personal[n]||{},k)?'Личное значение':'По шаблону: '+display(m.template[k]);}
  const input=(k)=>{
    const isBool=typeof rules[k]==='boolean',isOverride=!dept&&personal&&Object.hasOwn(m.personal[n],k);
    const label=PulseMotivation.labels[k]||PulseMotivation.targetLabels[k];
    const attr=' data-mot-field="'+k+'" aria-label="'+html(label)+'" '+(canWrite?'':'disabled');
    let field;
    if(isBool)field='<select'+attr+'>'+(!dept&&personal?'<option value="" '+(!isOverride?'selected':'')+'>По шаблону · '+display(m.template[k])+'</option>':'')+
      [true,false].map(v=>'<option value="'+v+'" '+((dept||!personal||isOverride)&&rules[k]===v?'selected':'')+'>'+(v?'Да':'Нет')+'</option>').join('')+'</select>';
    else field='<input type="number" min="0" step="'+(k==='yearDays'?'any':'1')+'" '+attr+' value="'+(canWrite&&!dept&&!isOverride?'':rules[k])+'" placeholder="'+m.template[k]+'">';
    if(shared&&!dept){
      const reset=canWrite?'<button type="button" class="mot-reset" data-reset-mot-field="'+k+'" title="Вернуть к шаблону" aria-label="Вернуть к шаблону: '+html(label)+'" '+(isOverride?'':'hidden')+'>↶</button>':'';
      return '<div class="mot-field" data-mot-control="'+k+'"><div>'+field+reset+'</div><small data-mot-source>'+html(sourceLabel(k))+'</small></div>';
    }
    const monetary=/^(salary|seniorityRate|deal(?:Base|Below|Above|Floor|AtZero)|(?:conv1|conv24|check)(?:Base|UnderThreshold|Below|Above|Floor)|totalFloor)$/.test(k);
    return !dept&&monetary?'<span class="salary-private">'+field+'</span>':field;
  };
  const target=(v,s)=>'<span class="mot-goal">'+goal(v,s)+'</span>';
  const component=(name,base,objective,threshold,below,above)=>'<tr><th>'+name+'</th><td>'+input(base)+'</td><td>'+objective+'</td><td>'+(threshold?input(threshold):'–')+'</td><td>'+(below?input(below):'–')+'</td><td>'+(above?input(above):'–')+'</td></tr>';
  const [year,month]=key.split('-').map(Number);
  const tenure=dept?null:getSeniorityBonus(n,1,1,rules,new Date(year,month,0,12));
  const scenarios=dept&&shared?'':dept?'<div class="mot-scenario"><small>ФОТ отдела по плану</small><b>'+forecastText(moneyOrDash(summary.total))+'</b></div>':[50,100,125].map(k=>'<div class="mot-scenario"><small>'+k+'% · '+(g?Math.round(g.deals*k/100):'–')+' сд.</small><b>'+privateSalary(moneyOrDash(info.salary(k)))+'</b></div>').join('');
  if(keepFields&&detail.querySelector('[data-mot-scenarios]')){
    detail.querySelector('[data-mot-scenarios]').innerHTML=scenarios;
    for(const control of detail.querySelectorAll('[data-mot-control]')){
      const k=control.dataset.motControl;
      control.querySelector('[data-mot-source]').textContent=sourceLabel(k);
      const reset=control.querySelector('[data-reset-mot-field]');if(reset)reset.hidden=!Object.hasOwn(m.personal[n]||{},k);
    }
    return;
  }
  const switcher=dept?'<span>Шаблон месяца</span>':'<div class="mot-switch"><button type="button" data-pay-mode="template" aria-pressed="'+!personal+'" '+(!writable?'disabled':'')+'>'+((shared&&personal&&writable)?'Вернуть всё к шаблону':'Шаблон')+'</button><button type="button" data-pay-mode="personal" aria-pressed="'+personal+'" '+(!writable?'disabled':'')+'>Личные условия</button></div>';
  const rows=component('Оклад','salary','–')+component('Стаж','seniorityRate',dept||!tenure.startDate?'–':target(Math.max(0,tenure.years),' лет'),'seniorityFrom')+
    component('Сделки','dealBase',shared?input('deals'):dept?'Из плана':target(g?.deals,' сд.'),null,'dealBelow','dealAbove')+
    component('OFBFL','conv1Base',shared?input('conv1'):dept?'Из плана':target(g?.conv1,'%'),'conv1Threshold','conv1Below','conv1Above')+
    component('AG/R/OP','conv24Base',shared?input('conv24'):dept?'Из плана':target(g?.conv24,'%'),'conv24Threshold','conv24Below','conv24Above')+
    component('Средний чек','checkBase',shared?input('avgCheck'):dept?'Из плана':target(g?.avgCheck,' ₽'),'checkThreshold','checkBelow','checkAbove');
  const extras=['conversionMonths','checkStep','minDealsPayroll','minDealsPremium','conv1UnderThreshold','conv24UnderThreshold','checkUnderThreshold','dealAtZero','dealFloor','conv1Floor','conv24Floor','totalFloor','yearDays','dealWarnGap','prorateSalary','prorateSeniority','prorateDeals','prorateConv1','prorateConv24','prorateCheck'];
  detail.innerHTML='<div class="plan-detail-head">'+planAvatar(n,44,personal||dept?'own':'inherited')+'<div><h3>'+html(n)+'</h3>'+switcher+'</div></div>'+
    '<div class="mot-scenarios" data-mot-scenarios>'+scenarios+'</div>'+
    '<div class="plan-table-wrap"><table class="plan-table mot-table"><thead><tr><th>Составляющая</th><th>База, ₽</th><th>Цель</th><th>Порог</th><th>Шаг ниже, ₽</th><th>Шаг выше, ₽</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    (dept&&!shared?'<label class="mot-default">Норма сделок без раскладки '+input('fallbackDeals')+'</label>':'')+
    '<details class="mot-extra"><summary>Правила начисления</summary><div class="mot-extra-grid">'+extras.map(k=>'<label>'+html(PulseMotivation.labels[k])+' '+input(k)+'</label>').join('')+'</div></details>';
}
function changeMotivationField(input){
  if(!editRights()||planEditor.tab!=='motivation')return;
  const key=input.dataset.motField,m=editorMotivation(),name=planEditor.name;
  const shared=!privatePayrollEnabled();
  if(!(Object.hasOwn(PulseMotivation.defaults,key)||shared&&Object.hasOwn(PulseMotivation.targetLabels,key))||name!=='Отдел'&&!Object.hasOwn(m.personal,name))return;
  const destination=name==='Отдел'?m.template:m.personal[name],raw=input.value;
  if(raw===''&&name!=='Отдел'&&!input.validity?.badInput)delete destination[key];
  else{
    const v=typeof PulseMotivation.defaults[key]==='boolean'?raw==='true':Number(raw);
    if(raw===''||input.validity?.badInput||!(shared?PulseMotivation.validSharedField(key,v):PulseMotivation.validField(key,v))){input.setAttribute('aria-invalid','true');planEl('plans-error').textContent='Проверьте значение «'+(PulseMotivation.labels[key]||PulseMotivation.targetLabels[key])+'».';planEl('plans-save').disabled=true;return;}
    destination[key]=v;
  }
  input.removeAttribute('aria-invalid');planMark('motivation');renderPlanEditor(true);
}
async function saveMotivationChanges(edits){
  const id=planEditor.requestId??=crypto.randomUUID();
  if(window.PulseAccess.mode!=='preview')return window.PulseAccess.savePayroll(edits,planEditor.payVersion,id);
  const storageKey='pulse_preview_payroll_book';
  const write=()=>{
    const current=JSON.parse(localStorage.getItem(storageKey)||'null');
    if(current?.version===id)return current;
    if((current?.version||null)!==planEditor.payVersion)throw Error('В другом окне изменились условия. Сверьте черновик.');
    const sales={...salesMonths},pay={...motivationMonths};
    for(const [key,v] of Object.entries(edits)){sales[key]=v.sales;pay[key]=v.motivation;}
    const rows=PulseMotivation.encode(pay),old=PulseMotivation.encode(motivationMonths);
    const map=rs=>new Map(rs.map(r=>[JSON.stringify(r.slice(0,3)),r[3]]));
    const before=map(old),after=map(rows),changes=[];
    for(const k of new Set([...before.keys(),...after.keys()]))if(before.get(k)!==after.get(k))changes.push([...JSON.parse(k),before.get(k)??'',after.get(k)??'']);
    const journal=[...(current?.journal||[]),{when:new Date().toISOString(),who:'Локальный просмотр',changes}];
    const value={version:id,ownName:'',plansGrid:PulsePlans.encode(sales),motivationGrid:rows,department:{},journal};
    localStorage.setItem(storageKey,JSON.stringify(value));return value;
  };
  return navigator.locks? navigator.locks.request(storageKey,write):write();
}
