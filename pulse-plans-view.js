// The editor holds uncommitted changes in memory, including when Sheets refuses a write.
'use strict';
function privatePayrollEnabled(){return window.PulsePlanStore?.usesPrivatePayroll(window.PULSE_GOOGLE_CONFIG)===true;}
const planEditor={key:'',name:'Отдел',tab:'sales',motivation:{},drafts:{},base:[],salaryBase:[],salesDirty:new Set(),payDirty:new Set(),payVersion:null,requestId:null,dirty:new Set(),saving:false};
const planEl=id=>document.getElementById(id);
let rosterRows;
const planEventsByMonth=new Map(),activityByPeriod=new Map();
function indexPlanEvents(){
  if(rosterRows===allRows)return;
  rosterRows=allRows;planEventsByMonth.clear();activityByPeriod.clear();
  for(const row of allRows){
    const name=row[COL.responsible];
    if(!isStatRow(row)||isTechMop(name))continue;
    const sold=row._kind==='deal',date=parseDate(row[sold?COL.datePaid:COL.dateCreated]);
    if(!date)continue;
    const day=dateKey(date),key=day.slice(0,7),kind=sold?'deal':'meeting';
    if(pulseSnapshot?.date&&day>pulseSnapshot.date)continue;
    if(!planEventsByMonth.has(key))planEventsByMonth.set(key,{rows:[],people:new Map()});
    const events=planEventsByMonth.get(key);events.rows.push(row);
    if(!events.people.has(name))events.people.set(name,{deal:'',meeting:''});
    const activity=events.people.get(name);if(day>activity[kind])activity[kind]=day;
  }
}
function planActivity(key){
  indexPlanEvents();
  if(!activityByPeriod.has(key)){
    const people=new Map();
    for(const [period,events] of planEventsByMonth){
      if(period>key)continue;
      for(const [name,dates] of events.people){
        if(!people.has(name))people.set(name,{deal:'',meeting:''});
        const last=people.get(name);
        for(const kind of ['deal','meeting'])if(dates[kind]>last[kind])last[kind]=dates[kind];
      }
    }
    activityByPeriod.set(key,people);
  }
  return activityByPeriod.get(key);
}
function activeSince(dates,from){return !!dates&&(dates.meeting>=from||dates.deal>=from);}
function planRoster(key,m){
  if(privatePayrollEnabled()&&window.PulseAccess?.ready&&!window.PulseAccess.admin){
    const name=payrollView?.ownName;
    return name&&(m?.members[name]||planActivity(key).has(name))?[name]:[];
  }
  const names=new Set(Object.keys(m?.members||{})),from=relativeMonth(key,-3)+'-01';
  for(const [name,dates] of planActivity(key))if(activeSince(dates,from))names.add(name);
  return [...names].filter(n=>n&&!isTechMop(n)&&n!=='Не указан').sort((a,b)=>a.localeCompare(b,'ru'));
}
function planIncluded(key,m,name){
  if(m.members[name]?.included!==undefined)return m.members[name].included;
  return PulsePlans.participates(m,name)&&activeSince(planActivity(key).get(name),relativeMonth(key,-2)+'-01');
}
function personSalesPlan(key,m,name){return planIncluded(key,m,name)?PulsePlans.personal(m,name):null;}
function departmentPlan(key,m,names=planRoster(key,m)){
  if(window.PulseAccess?.ready&&!window.PulseAccess.admin&&payrollView?.department?.[key])return PulsePlans.copy(payrollView.department[key].sales);
  return PulsePlans.department(m,names.filter(n=>planIncluded(key,m,n)));
}
function activityText(key,name,m){
  if(name==='Отдел')return '';
  const dates=planActivity(key).get(name);
  const display=d=>d?d.split('-').reverse().join('.'):'нет в данных';
  const stored=m.members[name]&&!activeSince(dates,relativeMonth(key,-3)+'-01');
  return '<p class="plan-activity">Последняя встреча '+display(dates?.meeting)+' · Последняя сделка '+display(dates?.deal)+(stored?' · сотрудник есть в плане месяца':'')+'</p>';
}
function personRow(name,selected,label,detail,personal=false){
  const badge=personal?'<span class="plan-person-badge" title="Личные условия мотивации">личн.</span>':'';
  return '<button type="button" class="plan-person" data-person="'+htmlText(name)+'" title="'+htmlText(name)+'" aria-pressed="'+(name===selected)+'">'+planAvatar(name,32,label)+'<span><span class="plan-person-title"><b>'+htmlText(shortMopName(name))+'</b>'+badge+'</span><small>'+detail+'</small></span></button>';
}
function salesByProduct(rows,standaloneMinor){
  const products=Object.create(null);
  for(const r of rows){
    const {names,primary}=saleItems(r);
    if(standaloneMinor)standaloneMinor.set(primary,(standaloneMinor.get(primary)||0)+Math.round(parseSum(r[COL.sum])*100));
    for(const n of names){const v=products[n]??={total:0,separate:0,embedded:0};v.total++;v[n===primary?'separate':'embedded']++;}
  }
  return products;
}
function factsForPlan(key,rows,person=null){
  const source=person===null?rows:rows.filter(r=>r[COL.responsible]===person);
  const deals=source.filter(isPaidRow),minor=new Map(),products=salesByProduct(deals,minor),plan=PulsePlans.blank();
  let unmatched=0;
  for(const [name,v] of Object.entries(products)){
    if(['Основной товар не определён','Без товарных строк'].includes(name)){unmatched+=v.separate;continue;}
    const totalMinor=minor.get(name)||0;
    const check=v.separate?Number((totalMinor/v.separate/100000).toPrecision(15)):0;
    if(Math.round(check*v.separate*100000)!==totalMinor)throw Error('Не удалось точно перенести сумму договоров по товару «'+name+'».');
    plan.products[name]={total:v.total,separate:v.separate,check};
  }
  const [year,month]=key.split('-').map(Number),conv=calcConversionsDirect(source,person,year,new Set([month]));
  plan.conv1=conv.conv1;plan.conv24=conv.conv24;
  const owners=person===null?source.map(r=>r[COL.responsible]):[person];
  const collected=collectionTotal(owners,key);
  plan.collection=collected.value===null?null:Math.round(collected.value*100)/100000;
  PulsePlans.checkPlan(plan);
  return {plan,unmatched};
}
function fillPreviousFacts(m,name,names){
  const key=planEditor.key,source=relativeMonth(key,-1),asOf=pulseSnapshot?.date;
  if(!asOf||source>asOf.slice(0,7))throw Error('За '+source+' ещё нет факта в загруженном срезе.');
  indexPlanEvents();
  if(![...planEventsByMonth.keys()].some(month=>month<=source))throw Error('За '+source+' нет данных в загруженной истории.');
  const rows=planEventsByMonth.get(source)?.rows||[],draft=PulsePlans.copy(m),dept=name==='Отдел';
  if(!dept&&!planIncluded(key,m,name))throw Error('Сначала включите менеджера в план месяца.');
  const targets=dept?names.filter(n=>planIncluded(key,m,n)):[name];
  if(dept&&draft.mode==='managers'&&!targets.length)throw Error('Сначала включите хотя бы одного менеджера в план месяца.');
  let unmatched=0,collectionMissing=false;
  if(dept)delete draft.archive;
  else preserveDepartmentDefault(draft);
  if(dept){
    const result=factsForPlan(source,rows);
    if(draft.mode==='managers')draft.factConversions={conv1:result.plan.conv1,conv24:result.plan.conv24};
    else{draft.department=result.plan;unmatched=result.unmatched;collectionMissing=result.plan.collection===null;}
  }
  const field=draft.mode==='department'?'allocated':'personal';
  for(const n of targets){
    const result=factsForPlan(source,rows,n);
    (draft.members[n]??={})[field]=result.plan;
    if(!dept||draft.mode==='managers')unmatched+=result.unmatched;
    if(result.plan.collection===null)collectionMissing=true;
  }
  PulsePlans.validate(draft);
  planEditor.drafts[key]=draft;
  const period=source===asOf.slice(0,7)?source+' по '+asOf.split('-').reverse().join('.'):source;
  const who=dept?(draft.mode==='managers'?'Заполнены личные планы. Шаблон сохранён':'Заполнены отдел и личная раскладка')+' · менеджеров '+targets.length:shortMopName(name);
  return who.replace(/\.$/,'')+'. Факт за '+period+'.'+(unmatched?' Договоров без установленного основного товара - '+unmatched+'. Их сумма в товарный план не вошла.':'')+
    (collectionMissing?' Данные о сборе недоступны.':'');
}
function historyWeights(key,count){
  const from=relativeMonth(key,-count),to=relativeMonth(key,-1),groups=new Map();
  for(const r of allRows){
    if(!isPaidRow(r)||isTechMop(r[COL.responsible]))continue;
    const d=parseDate(r[COL.datePaid]);if(!d)continue;
    const k=monthKey(d.getFullYear(),d.getMonth()+1),n=r[COL.responsible];
    if(k>=from&&k<=to){if(!groups.has(n))groups.set(n,[]);groups.get(n).push(r);}
  }
  const byName=new Map([...groups].map(([n,rows])=>[n,salesByProduct(rows)])),owners=pulseSnapshot?.collections?.owners||{};
  return (n,product,field)=>field==='collection'?(owners[n]||[]).reduce((s,[d,,minor])=>s+(d.slice(0,7)>=from&&d.slice(0,7)<=to?minor:0),0):byName.get(n)?.[product]?.[field]||0;
}
function editMonth(key=planEditor.key){return planEditor.drafts[key]??=PulsePlans.copy(salesMonths[key]||PulsePlans.month());}
const planCalendar=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Novosibirsk',year:'numeric',month:'2-digit'});
function legacyPlanView(key,m){
  const historic=key<planCalendar.format(new Date());
  if(!m.archive&&(historic||salesMonths[key]||planEditor.salesDirty.has(key)))return null;
  const [year,month]=key.split('-').map(Number);
  return {historic,source:m.archive||{plan:legacyPlan(year,month),defaults:{...settings.planDefault},products:settings.productPlans[key]||{}},
    label:historic?'Архивный план':'План по умолчанию (как раньше)'};
}
// A change to one person must leave the month's previous department target intact.
function preserveDepartmentDefault(m){
  const legacy=legacyPlanView(planEditor.key,m);
  if(legacy&&!m.archive)m.archive=legacy.source;
}
function setPlanParticipation(m,name,included){
  preserveDepartmentDefault(m);
  if(m.mode==='managers'&&planIncluded(planEditor.key,m,name)!==included)delete m.factConversions;
  (m.members[name]??={}).included=included;
}
function useEditedConversions(m,before,after){
  if(m.mode!=='managers'||!m.factConversions)return;
  for(const key of ['conv1','conv24'])if(before[key]!==after[key])delete m.factConversions[key];
  if(!Object.keys(m.factConversions).length)delete m.factConversions;
}
function planMark(kind='sales',key=planEditor.key){
  planEditor.requestId=null;planEditor.dirty.add(key);
  if(kind!=='motivation')planEditor.salesDirty.add(key);
  if(kind!=='sales')planEditor.payDirty.add(key);
  planEl('plans-error').textContent='';planEl('plans-fact-note').textContent='';planEl('plans-resume').hidden=true;
}
function planAvatar(n,size,state){
  const dept=n==='Отдел',color=dept?{bg:'#e5edf7',tc:'#315b88'}:getMopColor(n);
  return '<span class="plan-avatar staff-avatar '+state+'" style="--avatar:'+size+'px;background:'+color.bg+';color:'+color.tc+'">'+(dept?'ОП':staffAvatarContent(n))+'</span>';
}
function planStatus(m,n){
  if(n==='Отдел')return m.mode==='managers'?'сумма планов':'план отдела';
  if(!planIncluded(planEditor.key,m,n))return 'не в плане';
  if(m.mode==='managers')return m.members[n]?.personal?'личный':'шаблон';
  return m.members[n]?.allocated?'личный':'не задан';
}
function planNumbers(t){return fmt(t.deals)+' сд. · '+boardNumber(t.amount/1e6,2)+' млн';}
function editRights(){return payrollOwner()&&!payrollView?.unavailable&&!planEditor.saving;}
function clearPlanEditor(){
  if(planEl('plans-forward'))planEl('plans-forward').hidden=true;
  if(planEl('plans-resume'))planEl('plans-resume').hidden=true;
  planEditor.drafts={};planEditor.motivation={};planEditor.tab='sales';planEditor.payVersion=null;planEditor.requestId=null;planEditor.dirty.clear();planEditor.salesDirty.clear();planEditor.payDirty.clear();planEditor.base=[];planEditor.salaryBase=[];planEditor.name='Отдел';planEditor.key='';planEditor.saving=false;
  for(const id of ['plans-list','plans-detail','plans-score','plans-error','plans-fact-note','plans-status','plans-period']){const node=planEl(id);if(node)node.textContent='';}
}
function clearPlansProtectedView(){
  clearPlanEditor();rosterRows=null;planEventsByMonth.clear();activityByPeriod.clear();
}
function openPlans(){
  if(!window.PulseAccess?.ready)return;
  const fromSettings=planEl('settings-panel').classList.contains('open');
  clearPlanEditor();closeSettings();if(fromSettings)planEl('settings-button').focus();
  planEditor.key=monthKey(activeYear,singlePeriodMonth()?[...activeMonths][0]:new Date().getMonth()+1);
  planEditor.base=salesGrid;planEditor.salaryBase=salaryGrid;planEditor.payVersion=payrollView?.version||null;renderPlanEditor();openPulseModal('plans-dialog');
}
function renderPlanEditor(keepFields=false){
  planEl('plans-salary-eye').hidden=!!payrollView?.unavailable;
  if(payrollView?.unavailable){
    planEl('plans-list').textContent='';planEl('plans-score').textContent='';planEl('plans-detail').textContent='Закрытая книга планов и мотивации пока не подключена.';
    for(const id of ['plans-modes','plans-read-mode','plans-footer-actions','plans-add-person','plans-save','plan-tabs'])planEl(id).hidden=true;
    planEl('plans-status').textContent='Данные недоступны';return;
  }
  planEl('plan-tabs').hidden=false;
  for(const tab of planEl('plan-tabs').querySelectorAll('button'))tab.setAttribute('aria-pressed',String(tab.dataset.planTab===planEditor.tab));
  const m=editMonth(),roster=planRoster(planEditor.key,m),sharedKpi=planEditor.tab==='motivation'&&!privatePayrollEnabled();
  const names=sharedKpi?[...new Set([...roster,...allMops,...Object.keys(editorMotivation().personal),sharedEmployeeName])]
    .filter(n=>n&&!isTechMop(n)&&n!=='Не указан').sort((a,b)=>a.localeCompare(b,'ru')):roster;
  const all=['Отдел',...names],selected=planEditor.name,owner=payrollOwner();
  if(!all.includes(selected))planEditor.name='Отдел';
  const dept=departmentPlan(planEditor.key,m,roster),current=planEditor.name,isDept=current==='Отдел',canEdit=editRights(),p=isDept?(m.mode==='department'?m.department:m.template):personSalesPlan(planEditor.key,m,current);
  const legacy=legacyPlanView(planEditor.key,m);
  const fmtAvg=t=>t.avgCheck===null?'–':boardNumber(t.avgCheck/1000,1),period=new Date(planEditor.key+'-15T12:00:00');
  planEl('plans-period').textContent=period.toLocaleDateString('ru-RU',{month:'long',year:'numeric'}).replace(/ г\.$/,'');
  planEl('plans-score').innerHTML=[['Сделки',dept.deals],['Сумма, млн ₽',boardNumber(dept.amount/1e6,2)],['Ср. чек, тыс. ₽',fmtAvg(dept)],['Сбор, тыс. ₽',dept.plan.collection?.toLocaleString('ru-RU',{maximumFractionDigits:5})??'–'],
    ...Object.entries(dept.plan.products).filter(([n])=>n!=='БФЛ').sort((a,b)=>b[1].total-a[1].total).slice(0,2).map(([n,v])=>[n+', шт.',v.total])]
    .map(([k,v])=>'<div><small>'+htmlText(k)+'</small><strong>'+htmlText(String(v))+'</strong></div>').join('');
  planEl('plans-modes').hidden=!owner;
  planEl('plans-read-mode').hidden=owner;
  planEl('plans-read-mode').textContent=legacy?legacy.label:PulsePlans.modes[m.mode];
  for(const btn of planEl('plans-modes').querySelectorAll('button')){btn.setAttribute('aria-pressed',String(btn.dataset.mode===m.mode));btn.disabled=!canEdit;}
  const row=n=>{
    const state=planStatus(m,n),entry=n==='Отдел'?dept:personSalesPlan(planEditor.key,m,n),t=n==='Отдел'?dept:entry?PulsePlans.sum(entry):null;
    const label=state==='личный'||n==='Отдел'?'own':state==='шаблон'?'inherited':'unset';
    return personRow(n,current,label,(t?planNumbers(t)+' · ':'')+state);
  };
  planEl('plans-list').innerHTML=all.map(row).join('');
  planEl('plans-add-person').hidden=!owner;planEl('plans-footer-actions').hidden=!owner;planEl('plans-save').hidden=!owner;
  planEl('plans-save').disabled=!canEdit||!planEditor.dirty.size;
  planEl('plans-status').textContent=payrollView?.unavailable?'Закрытая книга ФОТ не подключена':owner?(planEditor.saving?'Сохраняем…':planEditor.dirty.size?'Есть несохранённые изменения':'Сохранено'):'Только просмотр';
  const state=planStatus(m,current),isPersonal=state==='личный',enabled=canEdit&&(isDept||isPersonal),included=isDept||planIncluded(planEditor.key,m,current);
  const fill=planEl('plans-fill-facts');
  fill.hidden=false;fill.disabled=!canEdit||!included;
  fill.title=isDept?'Заполнить план отдела и планы включённых менеджеров':included?'Заполнить только план '+shortMopName(current):'Сначала включите менеджера в план месяца';
  const action=(id,label)=>'<button type="button" class="plan-action" data-action="'+id+'">'+label+'</button>';
  const visiblePlan=p||PulsePlans.blank(),t=isDept&&m.mode==='managers'?PulsePlans.sum(m.template):p?PulsePlans.sum(p):null;
  const summary=(isDept&&m.mode==='managers'?'Шаблон менеджера · ':'')+(t?planNumbers(t)+' · чек '+fmtAvg(t)+' тыс. ₽':state);
  const actualRates=Object.entries({conv1:'OFBFL',conv24:'AG/R/OP'}).filter(([k])=>Object.hasOwn(m.factConversions||{},k)).map(([k,label])=>label+' '+convText(m.factConversions[k])).join(' · ');
  const rateNote=isDept&&m.mode==='managers'?'<p data-dept-rates class="plan-activity" '+(actualRates?'':'hidden')+'>Конверсии отдела по факту · '+actualRates+'</p>':'';
  const head='<div class="plan-detail-head">'+planAvatar(current,44,isPersonal||isDept?'own':state==='шаблон'?'inherited':'unset')+'<div><h3>'+htmlText(current)+'</h3><p>'+summary+'</p>'+rateNote+activityText(planEditor.key,current,m)+'</div></div>';
  let controls='';
  if(!isDept)controls='<div class="plan-tools"><label><input data-participates type="checkbox" '+(included?'checked ':'')+(canEdit?'':'disabled')+'> В плане</label>'+
    (included&&canEdit?action('personal',m.mode==='department'?(isPersonal?'Убрать':'Задать план'):(isPersonal?'Вернуть к шаблону':'Сделать личный план')):'')+'</div>';
  function numeric(value,attr,label,disabled= false,step='1',max=''){
    return '<input type="number" min="0" '+(max?'max="'+max+'" ':'')+'step="'+step+'" aria-label="'+htmlText(label)+'" '+attr+' value="'+(value??'')+'" '+(enabled&&!disabled?'':'disabled')+'>';
  }
  const items=Object.entries(visiblePlan.products).filter(([name])=>!isTrusteeDeposit(name));
  const rows=items.map(([n,v])=>'<tr data-product="'+htmlText(n)+'"><th>'+htmlText(n)+'</th><td>'+numeric(v.total,'data-field="total"','Всего '+n)+'</td><td>'+
    numeric(v.separate,'data-field="separate"','Отдельно '+n,n==='БФЛ')+'</td><td>'+numeric(Number(v.check.toFixed(5)),'data-field="check"','Чек '+n,false,'any')+'</td><td data-embedded>'+fmt(v.total-v.separate)+'</td><td>'+(enabled&&n!=='БФЛ'?action('remove','×'):'')+'</td></tr>').join('');
  const available=productPlanNames().filter(n=>!Object.hasOwn(visiblePlan.products,n));
  const add=enabled&&available.length?'<select aria-label="Добавить товар" data-add-product><option value="">+ Добавить товар</option>'+available.map(n=>'<option>'+htmlText(n)+'</option>').join('')+'</select>':'';
  const table='<div class="plan-table-wrap"><table class="plan-table"><thead><tr><th>Товар</th><th>Всего, шт.</th><th>Отдельно, шт.</th><th>Чек, тыс. ₽</th><th>В составе</th><th></th></tr></thead><tbody>'+rows+'</tbody></table></div>'+add;
  const metrics='<div class="plan-metrics">'+Object.entries(PulsePlans.metrics).map(([k,label])=>'<label>'+label+numeric(visiblePlan[k],'data-metric="'+k+'"',label,false,k==='collection'?'0.00001':'any')+'</label>').join('')+'</div>';
  let dist='';
  if(isDept&&m.mode==='department'){
    const present=names.filter(n=>planIncluded(planEditor.key,m,n)&&m.members[n]?.allocated),distributed=PulsePlans.aggregate(present.map(n=>m.members[n].allocated));
    const assigned=PulsePlans.sum(distributed).deals,byProduct=Object.entries(visiblePlan.products).map(([n,r])=>htmlText(n)+' '+(distributed.products[n]?.total||0)+' из '+r.total).join(' · ');
    const collection=distributed.collection??present.reduce((a,n)=>a+(m.members[n].allocated.collection||0),0);
    const pending=assigned!==dept.deals||Object.entries(visiblePlan.products).some(([n,r])=>(distributed.products[n]?.total||0)!==r.total||(distributed.products[n]?.separate||0)!==r.separate)||collection!==(visiblePlan.collection||0);
    dist='<div class="plan-dist"><b>Распределено '+assigned+' из '+dept.deals+' сделок</b><p>'+byProduct+(visiblePlan.collection===null?'':' · сбор '+collection.toLocaleString('ru-RU',{maximumFractionDigits:5})+' из '+visiblePlan.collection.toLocaleString('ru-RU',{maximumFractionDigits:5})+' тыс. ₽')+'</p>'+
      (canEdit?'<div class="plan-tools">'+action('equal','Поровну')+action('last','По доле прошлого месяца')+action('quarter','По доле 3 месяцев')+action('clear','Убрать раскладку')+
        (pending&&names.some(n=>planIncluded(planEditor.key,m,n)&&!m.members[n]?.allocated)?action('remainder','Разложить остаток поровну между теми, у кого не задан'):'')+'</div>':'')+'</div>';
  }
  const detail=planEl('plans-detail');
  if(planEditor.tab==='motivation'){
    if(legacy&&!keepFields)showLegacyPlan(m,names,legacy);
    if(sharedKpi){
      planEl('plans-modes').hidden=true;planEl('plans-read-mode').hidden=true;
      planEl('plans-add-person').hidden=true;planEl('plans-fill-facts').hidden=true;
    }
    renderMotivationEditor(m,names,keepFields);return;
  }
  if(keepFields){
    detail.querySelector('.plan-detail-head p').textContent=summary;
    const rates=detail.querySelector('[data-dept-rates]');if(rates){rates.hidden=!actualRates;rates.textContent='Конверсии отдела по факту · '+actualRates;}
    for(const row of detail.querySelectorAll('tr[data-product]')){
      const v=visiblePlan.products[row.dataset.product];
      if(row.dataset.product==='БФЛ')row.querySelector('[data-field="separate"]').value=v.separate;
      row.querySelector('[data-embedded]').textContent=fmt(v.total-v.separate);
    }
    const distribution=detail.querySelector('.plan-dist');if(distribution)distribution.outerHTML=dist;
  }else detail.innerHTML=head+controls+(p||isDept?table+metrics+dist:'<p class="plan-empty">'+(included?'Индивидуальный план не задан.':'Сотрудник исключён из плана месяца.')+'</p>');
  if(legacy)showLegacyPlan(m,names,legacy);
  if(privatePayrollEnabled())renderMotivationEditor(m,names,false);
}
function showLegacyPlan(m,names,legacy){
  const old=legacy.source.plan,n=planEditor.name,isDept=n==='Отдел',qty=isDept?old.total:old.deals,owner=editRights();
  const inLegacy=person=>person==='Отдел'||(m.members[person]?.included??(legacy.historic||planIncluded(planEditor.key,m,person)));
  const included=inLegacy(n);
  planEl('plans-score').innerHTML=[['Сделки',old.total],['Сумма, млн ₽',boardNumber(old.total*old.avgCheck/1e6,2)],['Ср. чек, тыс. ₽',fmt(old.avgCheck/1000)],['Сбор, тыс. ₽','–']]
    .map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('');
  for(const b of planEl('plans-modes').querySelectorAll('button'))b.disabled=true;
  planEl('plans-add-person').hidden=!owner||legacy.historic;
  planEl('plans-list').innerHTML=['Отдел',...names].map(person=>{
    const d=person==='Отдел'?old.total:old.deals;
    const active=inLegacy(person);
    const personal=m.members[person]?.allocated;
    if(active&&personal)return personRow(person,n,'own',planNumbers(PulsePlans.sum(personal))+' · личный');
    return personRow(person,n,active?'inherited':'unset',active?fmt(d)+' сд. · '+boardNumber(d*old.avgCheck/1e6,2)+' млн · '+(legacy.historic?'архив':'по умолчанию'):'не в плане');
  }).join('');
  if(!isDept&&personSalesPlan(planEditor.key,m,n))return;
  const products=Object.entries(legacy.source.products).filter(([name])=>!isTrusteeDeposit(name));
  planEl('plans-detail').innerHTML='<div class="plan-detail-head">'+planAvatar(n,44,included?'inherited':'unset')+'<div><h3>'+htmlText(n)+'</h3><p>'+(included?planNumbers({deals:qty,amount:qty*old.avgCheck})+' · чек '+fmt(old.avgCheck/1000)+' тыс. ₽':'Не в плане')+'</p>'+activityText(planEditor.key,n,m)+'</div></div>'+
    (!isDept&&!legacy.historic?'<div class="plan-tools"><label><input data-participates type="checkbox" '+(included?'checked ':'')+(owner?'':'disabled')+'> В плане</label></div>':'')+
    '<div class="plan-dist"><b>'+legacy.label+'</b><p>OFBFL '+old.conv1+'% · AG/R/OP '+old.conv24+'%</p><p>'+(products.length?products.map(([p,v])=>htmlText(p)+' '+v+' шт.').join(' · '):'Планы по отдельным товарам за месяц не задавались.')+'</p></div>'+
    (owner?'<button class="plan-action archive-activate" data-action="activate">Задать товарный план на этот месяц</button>':'');
}
function planOperation(fn,mark=true){
  if(!editRights())return;
  try{const note=fn();if(mark)planMark();if(typeof note==='string')planEl('plans-fact-note').textContent=note;renderPlanEditor();}catch(e){planEl('plans-error').textContent=e.message;}
}
function copyPlanMonth(from,to){
  const copySales=privatePayrollEnabled()||!!salesMonths[from]||planEditor.salesDirty.has(from);
  if(copySales)planEditor.drafts[to]=PulsePlans.copy(editMonth(from));
  const source=editorMotivation(from);
  planEditor.motivation[to]=privatePayrollEnabled()?PulseMotivation.rulesForCopy(source,editorMotivation(to)):PulsePlans.copy(source);
  planMark(copySales?'both':'motivation',to);
}
function sharedPlanChanges(){
  const changes=[];
  function append(title,base,keys,encode){
    if(!keys.size)return;
    const next=base.filter(row=>!keys.has(row[0]));
    for(const key of keys)next.push(...encode(key));
    if(!PulsePlanStore.same(base,next))changes.push({title,base,next});
  }
  append('Планы',planEditor.base,planEditor.salesDirty,key=>PulsePlans.encode({[key]:editMonth(key)}));
  append('Параметры ЗП',planEditor.salaryBase,planEditor.payDirty,key=>PulseMotivation.sharedRows(key,editorMotivation(key)));
  return changes;
}
function editPlanTarget(m){
  if(planEditor.name==='Отдел')return m.mode==='department'?m.department:m.template;
  const member=m.members[planEditor.name];
  return planIncluded(planEditor.key,m,planEditor.name)?member?.[m.mode==='department'?'allocated':'personal']:null;
}
function changePlanField(input){
  if(!editRights()||(!input.dataset.metric&&!input.dataset.field))return;
  const m=editMonth(),dest=editPlanTarget(m);if(!dest)return;
  const detail=planEl('plans-detail'),fields=detail.querySelectorAll('input[data-field]:enabled,input[data-metric]:enabled');
  const candidate=PulsePlans.copy(dest);
  try{
    for(const field of fields){
      if(field.validity.badInput)throw Error('Введите число.');
      const number=field.value===''?null:Number(field.value);
      if(field.dataset.metric)candidate[field.dataset.metric]=number;
      else{
        const product=candidate.products[field.closest('tr').dataset.product],key=field.dataset.field;
        // Keep the unrounded average when another field was edited.
        if(key!=='check'||number!==Number(product.check.toFixed(5)))product[key]=number;
      }
    }
    candidate.products.БФЛ.separate=candidate.products.БФЛ.total;
    PulsePlans.checkPlan(candidate);
    for(const field of fields)field.removeAttribute('aria-invalid');
    useEditedConversions(m,dest,candidate);
    Object.assign(dest,candidate);planMark();renderPlanEditor(true);
  }catch(e){input.setAttribute('aria-invalid','true');planEl('plans-error').textContent=e.message;planEl('plans-save').disabled=true;}
}
function editorHasInvalid(){return !!planEl('plans-detail').querySelector('[aria-invalid="true"]');}
function planNavigate(key){
  if(planEditor.saving||!PulsePlans.period.test(key))return;
  if(editorHasInvalid()&&!confirm('Отбросить неверное значение поля?'))return;
  planEditor.key=key;
  planEditor.name=planEditor.tab==='motivation'&&!payrollOwner()&&sharedEmployeeName?sharedEmployeeName:'Отдел';
  planEl('plans-error').textContent='';planEl('plans-fact-note').textContent='';renderPlanEditor();
}
function installPlans(){
  const dialog=planEl('plans-dialog'),detail=planEl('plans-detail');
  dialog.addEventListener('pulse-before-close',e=>{
    if(planEditor.saving||(planEditor.dirty.size||editorHasInvalid())&&!confirm('Закрыть окно и отказаться от несохранённых изменений?'))e.preventDefault();
  });
  dialog.addEventListener('close',clearPlanEditor);
  dialog.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    const m=editMonth(),n=planEditor.name,names=planRoster(planEditor.key,m);
    if(b.dataset.planTab){
      if(editorHasInvalid())return;
      planEditor.tab=b.dataset.planTab;
      if(planEditor.tab==='motivation'&&!payrollOwner()&&!privatePayrollEnabled()&&planEditor.name==='Отдел'&&sharedEmployeeName)planEditor.name=sharedEmployeeName;
      renderPlanEditor();return;
    }
    if(b.dataset.resetMotField&&editRights()&&planEditor.tab==='motivation'){
      const fields=editorMotivation().personal[n];
      if(fields&&Object.hasOwn(fields,b.dataset.resetMotField)){
        delete fields[b.dataset.resetMotField];planMark('motivation');renderPlanEditor();
      }
      return;
    }
    if(b.dataset.payMode&&planEditor.tab==='motivation'&&editRights()&&n!=='Отдел'){
      const pay=editorMotivation();
      if((b.dataset.payMode==='personal')===Object.hasOwn(pay.personal,n))return;
      if(b.dataset.payMode==='personal'){pay.personal[n]={};}
      else if(Object.hasOwn(pay.personal,n)){if(Object.keys(pay.personal[n]).length&&!confirm('Вернуть условия менеджера к шаблону месяца?'))return;delete pay.personal[n];}
      planMark('motivation');renderPlanEditor();return;
    }
    if(b.dataset.shift){planNavigate(relativeMonth(planEditor.key,Number(b.dataset.shift)));return;}
    if(b.dataset.person){if(editorHasInvalid()||b.dataset.person!=='Отдел'&&!canSeeSalary(b.dataset.person))return;planEditor.name=b.dataset.person;renderPlanEditor();return;}
    if(!editRights()||editorHasInvalid())return;
    if(b.dataset.mode){if(m.archive||m.mode===b.dataset.mode)return;planOperation(()=>{m.mode=b.dataset.mode;});return;}
    const action=b.dataset.action;if(!action)return;
    if(action==='fill-facts'){
      if(n==='Отдел'&&m.archive&&legacyPlanView(planEditor.key,m).historic&&!confirm('Заменить архивный план месяца на товарный в черновике?'))return;
      planOperation(()=>fillPreviousFacts(m,n,names));return;
    }
    if(action==='activate'){planOperation(()=>{delete m.archive;});return;}
    if(action==='add-person'){
      const name=prompt('ФИО менеджера')?.trim();if(!name)return;
      planOperation(()=>{if(!PulsePlans.safeName(name)||isTechMop(name)||['Отдел','Шаблон','Не указан'].includes(name))throw Error('Укажите ФИО менеджера.');setPlanParticipation(m,name,true);planEditor.name=name;});return;
    }
    if(action==='copy-previous'){
      const source=relativeMonth(planEditor.key,-1);
      if(!salesMonths[source]&&!motivationMonths[source]&&!planEditor.dirty.has(source)){planEl('plans-error').textContent='За прошлый месяц план ещё не задан.';return;}
      planOperation(()=>copyPlanMonth(source,planEditor.key),false);return;
    }
    if(action==='forward'){planEl('plans-forward').hidden=false;planEl('plans-through').min=relativeMonth(planEditor.key,1);planEl('plans-through').value=relativeMonth(planEditor.key,1);return;}
    if(action==='copy-through'){
      const until=planEl('plans-through').value;if(!PulsePlans.period.test(until)||until<=planEditor.key){planEl('plans-error').textContent='Выберите месяц после текущего.';return;}
      const keys=[];for(let k=relativeMonth(planEditor.key,1);k<=until;k=relativeMonth(k,1))keys.push(k);
      if(keys.some(k=>salesMonths[k]||motivationMonths[k]||planEditor.dirty.has(k))&&!confirm('Заменить существующие планы до '+until+' в черновике?'))return;
      planOperation(()=>{
        for(const k of keys)copyPlanMonth(planEditor.key,k);
        planEl('plans-forward').hidden=true;
      },false);return;
    }
    planOperation(()=>{
      if(action==='personal'){
        const member=m.members[n]??={},k=m.mode==='department'?'allocated':'personal';
        if(member[k]){
          useEditedConversions(m,member[k],m.template);
          delete member[k];
        }
        else if(m.mode==='managers')member[k]=PulsePlans.copy(m.template);
        else member[k]={...PulsePlans.blank(),conv1:m.department.conv1,conv24:m.department.conv24,
          products:Object.fromEntries(Object.entries(m.department.products).map(([product,value])=>[product,{...PulsePlans.line(),check:value.check}]))};
      }else if(action==='remove'){delete editPlanTarget(m).products[b.closest('tr').dataset.product];}
      else if(action==='clear'){for(const v of Object.values(m.members))delete v.allocated;}
      else if(['equal','last','quarter','remainder'].includes(action)){
        PulsePlans.allocate(m,names.filter(person=>planIncluded(planEditor.key,m,person)),action==='last'||action==='quarter'?historyWeights(planEditor.key,action==='last'?1:3):undefined,action==='remainder');
      }
    });
  });
  detail.addEventListener('change',e=>{
    const input=e.target,m=editMonth();if(!editRights())return;
    if(input.hasAttribute('data-participates')){planOperation(()=>setPlanParticipation(m,planEditor.name,input.checked));return;}
    if(input.hasAttribute('data-add-product')){if(input.value)planOperation(()=>{editPlanTarget(m).products[input.value]=PulsePlans.line();});return;}
  });
  detail.addEventListener('input',e=>{if(e.target.dataset.motField)changeMotivationField(e.target);else changePlanField(e.target);});
  planEl('plans-resume').addEventListener('click',()=>window.PulseAccess.resume());
  planEl('plans-save').addEventListener('click',async()=>{
    if(!editRights()||!planEditor.dirty.size||editorHasInvalid())return;
    const version=window.PulseAccess.version;
    try{
      planEditor.saving=true;renderPlanEditor();
      if(privatePayrollEnabled()){
        const edits=Object.fromEntries([...planEditor.dirty].map(k=>[k,{sales:editMonth(k),motivation:editorMotivation(k)}]));
        const result=await saveMotivationChanges(edits);if(version!==window.PulseAccess.version)return;
        receivePayView(result);planEditor.payVersion=result.version;planEditor.requestId=null;loadSalesGrid(result.plansGrid);
      }else{
        const changes=sharedPlanChanges();
        const result=changes.length?await saveSharedRows(changes):{};
        if(version!==window.PulseAccess.version)return;
        if(result['Планы'])loadSalesGrid(result['Планы']);
        if(result['Параметры ЗП'])loadSharedPayroll(result['Параметры ЗП']);
      }
      planEditor.base=salesGrid;planEditor.salaryBase=salaryGrid;planEditor.dirty.clear();planEditor.salesDirty.clear();planEditor.payDirty.clear();
      planEl('plans-error').textContent='';render({preserveMops:true});
    }catch(e){if(version===window.PulseAccess.version){planEl('plans-error').textContent=e.message;planEl('plans-resume').hidden=e.code!=='expired';}}
    finally{if(version===window.PulseAccess.version){planEditor.saving=false;renderPlanEditor();}}
  });
}
document.addEventListener('DOMContentLoaded',installPlans);

function goodsTarget(keys,name,person){
  const totals={total:0,separate:0,embedded:0};
  for(const key of keys){
    const m=salesMonths[key];
    let row;
    if(m&&(!m.archive||person&&m.members[person]?.allocated)){
      const names=planRoster(key,m);
      const plan=person?(names.includes(person)?personSalesPlan(key,m,person):null):departmentPlan(key,m,names).plan;
      row=plan?.products[name];
    }else if(!person){
      const total=(m?.archive?.products||settings.productPlans[key]||{})[name];
      if(total!=null)row={total};
    }
    for(const field of Object.keys(totals)){
      const value=field==='embedded'?(row?.separate==null?null:row.total-row.separate):row?.[field];
      if(value==null)totals[field]=null;else if(totals[field]!==null)totals[field]+=value;
    }
  }
  return totals;
}
function renderGoods(){
  const select=planEl('goods-owner'),person=select.value,rows=productPeriodRows(true).filter(r=>!person||r[COL.responsible]===person);
  const facts=salesByProduct(rows),terminated=salesByProduct(rows.filter(isTerminatedSale));
  const keys=productPlanMonths(),names=new Set([...productPlanNames(),...Object.keys(facts)]);
  for(const key of keys){
    const m=salesMonths[key];if(!m||m.archive&&!(person&&m.members[person]?.allocated))continue;
    const p=person?personSalesPlan(key,m,person):departmentPlan(key,m).plan;
    Object.keys(p?.products||{}).filter(n=>!isTrusteeDeposit(n)).forEach(n=>names.add(n));
  }
  const cell=(v,t,count=0)=>{
    const cls=conversionClass(v,t,t*.75),meter=dealPlanProgress(v,t,Math.max(v,t,1),cls,count)||terminationDelta(count);
    return '<td><b>'+fmt(v)+'</b><small> / '+(t==null?'–':fmt(t))+'</small>'+(meter?'<span class="goods-deal-meter">'+meter+'</span>':'')+'</td>';
  };
  planEl('goods-period').textContent=planEl('period-desc').textContent+' · '+fmt(rows.length)+' дог. · '+fmt(rows.reduce((s,r)=>s+parseSum(r[COL.sum]),0))+' ₽';
  planEl('goods-body').innerHTML=[...names].map(n=>({n,f:facts[n]||{total:0,separate:0,embedded:0},p:goodsTarget(keys,n,person)}))
    .sort((a,b)=>(a.n==='БФЛ'?-1:b.n==='БФЛ'?1:0)||b.f.total-a.f.total||a.n.localeCompare(b.n,'ru'))
    .map(({n,f,p})=>'<tr><th>'+htmlText(n)+'</th>'+['total','separate','embedded'].map(k=>cell(f[k],p[k],terminated[n]?.[k])).join('')+'</tr>').join('');
}
function openGoods(){
  if(!window.PulseAccess?.ready)return;
  const select=planEl('goods-owner'),keys=productPlanMonths(),names=new Set(productPeriodRows(true).map(r=>r[COL.responsible]));
  for(const k of keys)if(salesMonths[k])planRoster(k,salesMonths[k]).forEach(n=>names.add(n));
  select.innerHTML='<option value="">Отдел</option>'+[...names].filter(canSeeSalary).sort((a,b)=>a.localeCompare(b,'ru')).map(n=>'<option>'+htmlText(n)+'</option>').join('');
  select.value=activeMop&&canSeeSalary(activeMop)?activeMop:'';renderGoods();openPulseModal('goods-dialog');
}
function renderProductTile(rows){
  const facts=salesByProduct(rows),keys=productPlanMonths(),deptOnly=null;
  const names=['БФЛ','ВКИ','Адвокатский запрет'];
  const chosen=Object.keys(facts).filter(n=>!names.includes(n)&&goodsTarget(keys,n,deptOnly).total!==null);
  planEl('tile-goods').innerHTML=[...names,...chosen].filter(n=>facts[n]?.total||goodsTarget(keys,n,deptOnly).total!==null).map(n=>{
    const f=facts[n]||{total:0,separate:0,embedded:0},p=goodsTarget(keys,n,deptOnly);
    return '<span><b>'+htmlText(n)+'</b> '+f.total+' / '+(p.total??'–')+' <small>('+f.separate+' / '+f.embedded+')</small></span>';
  }).join('');
}
