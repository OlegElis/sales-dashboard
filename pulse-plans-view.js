// The editor holds uncommitted changes in memory, including when Sheets refuses a write.
'use strict';
const planEditor={key:'',name:'Отдел',drafts:{},base:[],dirty:new Set(),saving:false};
const planEl=id=>document.getElementById(id);
function planRoster(key,m){
  const names=new Set(Object.keys(m?.members||{})),since=relativeMonth(key,-3);
  for(const r of allRows){
    if(!isStatRow(r))continue;
    const date=parseDate(r[isPaidRow(r)?COL.datePaid:COL.dateCreated]);
    if(date){const k=monthKey(date.getFullYear(),date.getMonth()+1);if(k>=since&&k<=key)names.add(r[COL.responsible]);}
  }
  return [...names].filter(n=>n&&!isTechMop(n)&&n!=='Не указан').sort((a,b)=>a.localeCompare(b,'ru'));
}
function saleItems(row){
  const names=dealProducts(row),service=productPlanName(row._service);
  let primary=!String(row._service||'').includes(' + ')&&names.has(service)?service:null;
  if(!primary&&row._group==='БФЛ'&&names.has('БФЛ'))primary='БФЛ';
  if(!primary&&row._group==='Внесудебное банкротство'&&names.has(row._group))primary=row._group;
  // Keep one contract even when its other services have no CRM priority or its lines are missing.
  primary=primary||(names.size?'Основной товар не определён':'Без товарных строк');
  names.add(primary);
  return {names,primary};
}
function salesByProduct(rows){
  const products=Object.create(null);
  for(const r of rows){
    const {names,primary}=saleItems(r);
    for(const n of names){const v=products[n]??={total:0,separate:0,embedded:0};v.total++;v[n===primary?'separate':'embedded']++;}
  }
  return products;
}
function historyWeights(key,count){
  const from=relativeMonth(key,-count),to=relativeMonth(key,-1),groups=new Map();
  for(const r of allRows){
    if(!isPaidRow(r)||isTechMop(r[COL.responsible]))continue;
    const d=parseDate(r[COL.datePaid]),k=monthKey(d.getFullYear(),d.getMonth()+1),n=r[COL.responsible];
    if(k>=from&&k<=to){if(!groups.has(n))groups.set(n,[]);groups.get(n).push(r);}
  }
  const byName=new Map([...groups].map(([n,rows])=>[n,salesByProduct(rows)])),owners=pulseSnapshot?.collections?.owners||{};
  return (n,product,field)=>field==='collection'?(owners[n]||[]).reduce((s,[d,,minor])=>s+(d.slice(0,7)>=from&&d.slice(0,7)<=to?minor:0),0):byName.get(n)?.[product]?.[field]||0;
}
function editMonth(key=planEditor.key){return planEditor.drafts[key]??=PulsePlans.copy(salesMonths[key]||PulsePlans.month());}
function planMark(){planEditor.dirty.add(planEditor.key);planEl('plans-error').textContent='';}
function planAvatar(n,size,state){
  const dept=n==='Отдел',color=dept?{bg:'#e5edf7',tc:'#315b88'}:getMopColor(n);
  return '<span class="plan-avatar '+state+'" style="--avatar:'+size+'px;background:'+color.bg+';color:'+color.tc+'">'+(dept?'ОП':staffAvatarContent(n))+'</span>';
}
function planStatus(m,n){
  if(n==='Отдел')return m.mode==='managers'?'сумма планов':'план отдела';
  if(!PulsePlans.participates(m,n))return 'вне плана';
  if(m.mode==='managers')return m.members[n]?.personal?'личный':'шаблон';
  return m.members[n]?.allocated?'личный':'не задан';
}
function planNumbers(t){return fmt(t.deals)+' сд. · '+boardNumber(t.amount/1e6,2)+' млн';}
function editRights(){return payrollOwner()&&!planEditor.saving;}
function clearPlanEditor(){
  if(planEl('plans-forward'))planEl('plans-forward').hidden=true;
  planEditor.drafts={};planEditor.dirty.clear();planEditor.base=[];planEditor.name='Отдел';planEditor.key='';planEditor.saving=false;
  for(const id of ['plans-list','plans-detail','plans-score','plans-error','plans-status','plans-period']){const node=planEl(id);if(node)node.textContent='';}
}
function openPlans(){
  if(!window.PulseAccess?.ready)return;
  clearPlanEditor();closeSettings();planEditor.key=monthKey(activeYear,singlePeriodMonth()?[...activeMonths][0]:new Date().getMonth()+1);
  planEditor.base=salesGrid;renderPlanEditor();openPulseModal('plans-dialog');
}
function renderPlanEditor(){
  const m=editMonth(),names=planRoster(planEditor.key,m),all=['Отдел',...names],selected=planEditor.name,owner=payrollOwner();
  if(!all.includes(selected))planEditor.name='Отдел';
  const dept=PulsePlans.department(m,names),current=planEditor.name,isDept=current==='Отдел',canEdit=editRights(),p=isDept?(m.mode==='department'?m.department:m.template):PulsePlans.personal(m,current);
  const fmtAvg=t=>t.avgCheck===null?'–':boardNumber(t.avgCheck/1000,1),period=new Date(planEditor.key+'-15T12:00:00');
  planEl('plans-period').textContent=period.toLocaleDateString('ru-RU',{month:'long',year:'numeric'}).replace(/ г\.$/,'');
  planEl('plans-score').innerHTML=[['Сделки',dept.deals],['Сумма, млн ₽',boardNumber(dept.amount/1e6,2)],['Ср. чек, тыс. ₽',fmtAvg(dept)],['Сбор, тыс. ₽',dept.plan.collection??'–'],
    ...Object.entries(dept.plan.products).filter(([n])=>n!=='БФЛ').sort((a,b)=>b[1].total-a[1].total).slice(0,2).map(([n,v])=>[n+', шт.',v.total])]
    .map(([k,v])=>'<div><small>'+htmlText(k)+'</small><strong>'+htmlText(String(v))+'</strong></div>').join('');
  for(const btn of planEl('plans-modes').querySelectorAll('button')){btn.setAttribute('aria-pressed',String(btn.dataset.mode===m.mode));btn.disabled=!canEdit;}
  const row=n=>{
    const state=planStatus(m,n),entry=n==='Отдел'?dept:PulsePlans.personal(m,n),t=n==='Отдел'?dept:entry?PulsePlans.sum(entry):null;
    const label=state==='личный'||n==='Отдел'?'own':state==='шаблон'?'inherited':'unset';
    return '<button type="button" class="plan-person" data-person="'+htmlText(n)+'" aria-pressed="'+(n===current)+'">'+planAvatar(n,32,label)+'<span><b>'+htmlText(n)+'</b><small>'+(t?planNumbers(t)+' · ':'')+state+'</small></span></button>';
  };
  planEl('plans-list').innerHTML=all.map(row).join('');
  planEl('plans-add-person').hidden=!owner;planEl('plans-footer-actions').hidden=!owner;planEl('plans-save').hidden=!owner;
  planEl('plans-save').disabled=!canEdit||!planEditor.dirty.size;
  planEl('plans-status').textContent=owner?(planEditor.saving?'Сохраняем…':planEditor.dirty.size?'Есть несохранённые изменения':'Сохранено'):'Только просмотр';
  const state=planStatus(m,current),isPersonal=state==='личный',enabled=canEdit&&(isDept||isPersonal),included=isDept||PulsePlans.participates(m,current);
  const action=(id,label)=>'<button type="button" class="plan-action" data-action="'+id+'">'+label+'</button>';
  const visiblePlan=p||PulsePlans.blank(),t=isDept&&m.mode==='managers'?PulsePlans.sum(m.template):p?PulsePlans.sum(p):null;
  const head='<div class="plan-detail-head">'+planAvatar(current,44,isPersonal||isDept?'own':state==='шаблон'?'inherited':'unset')+'<div><h3>'+htmlText(current)+'</h3><p>'+(isDept&&m.mode==='managers'?'Шаблон менеджера · ':'')+(t?planNumbers(t)+' · чек '+fmtAvg(t)+' тыс. ₽':state)+'</p></div></div>';
  let controls='';
  if(!isDept)controls='<div class="plan-tools"><label><input data-participates type="checkbox" '+(included?'checked ':'')+(canEdit?'':'disabled')+'> В плане</label>'+
    (included&&canEdit?action('personal',m.mode==='department'?(isPersonal?'Убрать':'Задать план'):(isPersonal?'Вернуть к шаблону':'Сделать личный план')):'')+'</div>';
  function numeric(value,attr,label,disabled= false,step='1',max=''){
    return '<input type="number" min="0" '+(max?'max="'+max+'" ':'')+'step="'+step+'" aria-label="'+htmlText(label)+'" '+attr+' value="'+(value??'')+'" '+(enabled&&!disabled?'':'disabled')+'>';
  }
  const items=Object.entries(visiblePlan.products);
  const rows=items.map(([n,v])=>'<tr data-product="'+htmlText(n)+'"><th>'+htmlText(n)+'</th><td>'+numeric(v.total,'data-field="total"','Всего '+n)+'</td><td>'+
    numeric(v.separate,'data-field="separate"','Отдельно '+n,n==='БФЛ')+'</td><td>'+numeric(v.check,'data-field="check"','Чек '+n,false,'0.001')+'</td><td data-embedded>'+fmt(v.total-v.separate)+'</td><td>'+(enabled&&n!=='БФЛ'?action('remove','×'):'')+'</td></tr>').join('');
  const available=productPlanNames().filter(n=>!Object.hasOwn(visiblePlan.products,n));
  const add=enabled&&available.length?'<select aria-label="Добавить товар" data-add-product><option value="">+ Добавить товар</option>'+available.map(n=>'<option>'+htmlText(n)+'</option>').join('')+'</select>':'';
  const table='<div class="plan-table-wrap"><table class="plan-table"><thead><tr><th>Товар</th><th>Всего, шт.</th><th>Отдельно, шт.</th><th>Чек, тыс. ₽</th><th>В составе</th><th></th></tr></thead><tbody>'+rows+'</tbody></table></div>'+add;
  const metrics='<div class="plan-metrics">'+Object.entries(PulsePlans.metrics).map(([k,label])=>'<label>'+label+numeric(visiblePlan[k],'data-metric="'+k+'"',label,false,k==='collection'?'1':'any',k==='collection'?'':'100')+'</label>').join('')+'</div>';
  let dist='';
  if(isDept&&m.mode==='department'){
    const present=names.filter(n=>PulsePlans.participates(m,n)&&m.members[n]?.allocated),distributed=PulsePlans.aggregate(present.map(n=>m.members[n].allocated));
    const assigned=PulsePlans.sum(distributed).deals,byProduct=Object.entries(visiblePlan.products).map(([n,r])=>htmlText(n)+' '+(distributed.products[n]?.total||0)+' из '+r.total).join(' · ');
    const collection=distributed.collection??present.reduce((a,n)=>a+(m.members[n].allocated.collection||0),0);
    const pending=assigned!==dept.deals||Object.entries(visiblePlan.products).some(([n,r])=>(distributed.products[n]?.total||0)!==r.total)||collection!==(visiblePlan.collection||0);
    dist='<div class="plan-dist"><b>Распределено '+assigned+' из '+dept.deals+' сделок</b><p>'+byProduct+(visiblePlan.collection===null?'':' · сбор '+fmt(collection)+' из '+fmt(visiblePlan.collection)+' тыс. ₽')+'</p>'+
      (canEdit?'<div class="plan-tools">'+action('equal','Поровну')+action('last','По доле прошлого месяца')+action('quarter','По доле 3 месяцев')+action('clear','Убрать раскладку')+
        (pending&&names.some(n=>PulsePlans.participates(m,n)&&!m.members[n]?.allocated)?action('remainder','Разложить остаток поровну между теми, у кого не задан'):'')+'</div>':'')+'</div>';
  }
  planEl('plans-detail').innerHTML=head+controls+(p||isDept?table+metrics+dist:'<p class="plan-empty">'+(included?'Индивидуальный план не задан.':'Сотрудник исключён из плана месяца.')+'</p>');
  if(typeof showArchivedPlan==='function')showArchivedPlan(m,names);
}
function showArchivedPlan(m,names){
  if(!m.archive)return;
  const old=m.archive.plan,n=planEditor.name,isDept=n==='Отдел',qty=isDept?old.total:old.deals,owner=editRights();
  planEl('plans-score').innerHTML=[['Сделки',old.total],['Сумма, млн ₽',boardNumber(old.total*old.avgCheck/1e6,2)],['Ср. чек, тыс. ₽',fmt(old.avgCheck/1000)],['Сбор, тыс. ₽','–']]
    .map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('');
  for(const b of planEl('plans-modes').querySelectorAll('button'))b.disabled=true;
  planEl('plans-add-person').hidden=true;
  planEl('plans-list').innerHTML=['Отдел',...names].map(person=>{
    const d=person==='Отдел'?old.total:old.deals;
    return '<button type="button" class="plan-person" data-person="'+htmlText(person)+'" aria-pressed="'+(n===person)+'">'+planAvatar(person,32,'inherited')+'<span><b>'+htmlText(person)+'</b><small>'+fmt(d)+' сд. · '+boardNumber(d*old.avgCheck/1e6,2)+' млн · архив</small></span></button>';
  }).join('');
  const products=Object.entries(m.archive.products);
  planEl('plans-detail').innerHTML='<div class="plan-detail-head">'+planAvatar(n,44,'inherited')+'<div><h3>'+htmlText(n)+'</h3><p>'+planNumbers({deals:qty,amount:qty*old.avgCheck})+' · чек '+fmt(old.avgCheck/1000)+' тыс. ₽</p></div></div>'+
    '<div class="plan-dist"><b>Архивный план</b><p>OFBFL '+old.conv1+'% · AG/R/OP '+old.conv24+'%</p><p>'+(products.length?products.map(([p,v])=>htmlText(p)+' '+v+' шт.').join(' · '):'Планы по отдельным товарам за месяц не задавались.')+'</p></div>'+
    (owner?'<button class="plan-action archive-activate" data-action="activate">Задать товарный план на этот месяц</button>':'');
}
function planOperation(fn){
  if(!editRights())return;
  try{fn();planMark();renderPlanEditor();}catch(e){planEl('plans-error').textContent=e.message;}
}
function editPlanTarget(m){
  if(planEditor.name==='Отдел')return m.mode==='department'?m.department:m.template;
  const member=m.members[planEditor.name];
  return PulsePlans.participates(m,planEditor.name)?member?.[m.mode==='department'?'allocated':'personal']:null;
}
function changePlanField(input){
  if(!editRights())return;
  const m=editMonth(),dest=editPlanTarget(m);if(!dest)return;
  const metric=input.dataset.metric,field=input.dataset.field,name=input.closest('tr')?.dataset.product;
  if(!metric&&!field)return;
  const candidate=PulsePlans.copy(dest),raw=input.value,number=raw===''?null:Number(raw);
  if(metric)candidate[metric]=number;else{
    candidate.products[name][field]=number;
    if(name==='БФЛ'&&field==='total')candidate.products[name].separate=number;
  }
  try{
    if(input.validity.badInput)throw Error('Введите число.');
    PulsePlans.checkPlan(candidate);Object.assign(dest,candidate);planMark();renderPlanEditor();
  }catch(e){input.setAttribute('aria-invalid','true');planEl('plans-error').textContent=e.message;planEl('plans-save').disabled=true;}
}
function editorHasInvalid(){return !!planEl('plans-detail').querySelector('[aria-invalid="true"]');}
function planNavigate(key){
  if(planEditor.saving||!PulsePlans.period.test(key))return;
  if(editorHasInvalid()&&!confirm('Отбросить неверное значение поля?'))return;
  planEditor.key=key;planEditor.name='Отдел';planEl('plans-error').textContent='';renderPlanEditor();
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
    if(b.dataset.shift){planNavigate(relativeMonth(planEditor.key,Number(b.dataset.shift)));return;}
    if(b.dataset.person){if(editorHasInvalid())return;planEditor.name=b.dataset.person;renderPlanEditor();return;}
    if(!editRights()||editorHasInvalid())return;
    if(b.dataset.mode){if(m.archive)return;planOperation(()=>{m.mode=b.dataset.mode;});return;}
    const action=b.dataset.action;if(!action)return;
    if(action==='activate'){planOperation(()=>{delete m.archive;});return;}
    if(action==='add-person'){
      const name=prompt('ФИО менеджера')?.trim();if(!name)return;
      planOperation(()=>{if(!PulsePlans.safeName(name)||isTechMop(name)||['Отдел','Шаблон','Не указан'].includes(name))throw Error('Укажите ФИО менеджера.');(m.members[name]??={}).included=true;planEditor.name=name;});return;
    }
    if(action==='copy-previous'){
      const source=relativeMonth(planEditor.key,-1);
      if(!salesMonths[source]&&!planEditor.dirty.has(source)&&!(typeof archivedFor==='function'&&archivedFor(source))){planEl('plans-error').textContent='За прошлый месяц план ещё не задан.';return;}
      planOperation(()=>{planEditor.drafts[planEditor.key]=PulsePlans.copy(editMonth(source));});return;
    }
    if(action==='forward'){planEl('plans-forward').hidden=false;planEl('plans-through').min=relativeMonth(planEditor.key,1);planEl('plans-through').value=relativeMonth(planEditor.key,1);return;}
    if(action==='copy-through'){
      const until=planEl('plans-through').value;if(!PulsePlans.period.test(until)||until<=planEditor.key){planEl('plans-error').textContent='Выберите месяц после текущего.';return;}
      const keys=[];for(let k=relativeMonth(planEditor.key,1);k<=until;k=relativeMonth(k,1))keys.push(k);
      if(keys.some(k=>salesMonths[k]||planEditor.dirty.has(k)||typeof archivedFor==='function'&&archivedFor(k))&&!confirm('Заменить существующие планы до '+until+' в черновике?'))return;
      planOperation(()=>{for(const k of keys){planEditor.drafts[k]=PulsePlans.copy(m);planEditor.dirty.add(k);}planEl('plans-forward').hidden=true;});return;
    }
    planOperation(()=>{
      if(action==='personal'){
        const member=m.members[n]??={},k=m.mode==='department'?'allocated':'personal';
        if(member[k])delete member[k];else member[k]=m.mode==='managers'?PulsePlans.copy(m.template):PulsePlans.blank();
      }else if(action==='remove'){delete editPlanTarget(m).products[b.closest('tr').dataset.product];}
      else if(action==='clear'){for(const v of Object.values(m.members))delete v.allocated;}
      else if(['equal','last','quarter','remainder'].includes(action)){
        PulsePlans.allocate(m,names,action==='last'||action==='quarter'?historyWeights(planEditor.key,action==='last'?1:3):undefined,action==='remainder');
      }
    });
  });
  detail.addEventListener('change',e=>{
    const input=e.target,m=editMonth();if(!editRights())return;
    if(input.hasAttribute('data-participates')){planOperation(()=>{(m.members[planEditor.name]??={}).included=input.checked;});return;}
    if(input.hasAttribute('data-add-product')){if(input.value)planOperation(()=>{editPlanTarget(m).products[input.value]=PulsePlans.line();});return;}
    changePlanField(input);
  });
  planEl('plans-save').addEventListener('click',async()=>{
    if(!editRights()||!planEditor.dirty.size||editorHasInvalid())return;
    const version=window.PulseAccess.version;
    try{
      const all={...salesMonths};for(const k of planEditor.dirty)all[k]=editMonth(k);
      const rows=PulsePlans.encode(all);
      planEditor.saving=true;renderPlanEditor();
      const written=await saveConfigRows('Планы',planEditor.base,rows);
      if(version!==window.PulseAccess.version)return;
      loadSalesGrid(written);planEditor.base=written;planEditor.dirty.clear();planEl('plans-error').textContent='';render({preserveMops:true});
    }catch(e){if(version===window.PulseAccess.version)planEl('plans-error').textContent=e.message;}
    finally{if(version===window.PulseAccess.version){planEditor.saving=false;renderPlanEditor();}}
  });
}
document.addEventListener('DOMContentLoaded',installPlans);

function goodsTarget(keys,name,person){
  const totals={total:0,separate:0,embedded:0};
  for(const key of keys){
    const m=salesMonths[key];
    let row;
    if(m&&!m.archive){
      const names=planRoster(key,m);
      const plan=person?(names.includes(person)?PulsePlans.personal(m,person):null):PulsePlans.department(m,names).plan;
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
  const facts=salesByProduct(rows),keys=productPlanMonths(),names=new Set([...productPlanNames(),...Object.keys(facts)]);
  for(const key of keys){
    const m=salesMonths[key];if(!m||m.archive)continue;
    const p=person?PulsePlans.personal(m,person):PulsePlans.department(m,planRoster(key,m)).plan;
    Object.keys(p?.products||{}).forEach(n=>names.add(n));
  }
  const cell=(v,t)=>'<td><b>'+fmt(v)+'</b><small> / '+(t==null?'–':fmt(t))+'</small></td>';
  planEl('goods-period').textContent=planEl('period-desc').textContent+' · '+fmt(rows.length)+' дог. · '+fmt(rows.reduce((s,r)=>s+parseSum(r[COL.sum]),0))+' ₽';
  planEl('goods-body').innerHTML=[...names].map(n=>({n,f:facts[n]||{total:0,separate:0,embedded:0},p:goodsTarget(keys,n,person)}))
    .sort((a,b)=>(a.n==='БФЛ'?-1:b.n==='БФЛ'?1:0)||b.f.total-a.f.total||a.n.localeCompare(b.n,'ru'))
    .map(({n,f,p})=>'<tr><th>'+htmlText(n)+'</th>'+cell(f.total,p.total)+cell(f.separate,p.separate)+cell(f.embedded,p.embedded)+'</tr>').join('');
}
function openGoods(){
  if(!window.PulseAccess?.ready)return;
  const select=planEl('goods-owner'),keys=productPlanMonths(),names=new Set(productPeriodRows(true).map(r=>r[COL.responsible]));
  for(const k of keys)if(salesMonths[k])planRoster(k,salesMonths[k]).forEach(n=>names.add(n));
  select.innerHTML='<option value="">Отдел</option>'+[...names].sort((a,b)=>a.localeCompare(b,'ru')).map(n=>'<option>'+htmlText(n)+'</option>').join('');
  select.value=activeMop||'';renderGoods();openPulseModal('goods-dialog');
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
