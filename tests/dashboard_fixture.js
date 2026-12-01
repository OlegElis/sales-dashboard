const vm=require('node:vm');
const fs=require('node:fs');
let defaultInput,defaultSettings;
function dashboard(source,date='2026-11-28T10:00:00+07:00',options={}){
  const feed=options.feed||(defaultInput??=JSON.parse(fs.readFileSync(process.env.PULSE_FEED||'out/legacy-pulse-feed.json','utf8')));
  const shared=options.settings||(defaultSettings??=JSON.parse(fs.readFileSync('out/google-access/settings-source.json','utf8')));
  const asset=options.asset||(name=>fs.readFileSync(name,'utf8'));
  class Element{
    constructor(){this.style={setProperty(k,v){this[k]=v;}};this.dataset={};this.children=[];this.value='';this.textContent='';this.attrs={};this.listeners={};this.classList={add(){},remove(){},toggle(){},contains(){return false;}};}
    set innerHTML(value){this._html=value;this.children=[];}get innerHTML(){return this._html||'';}
    insertAdjacentHTML(_,value){this._html=(this._html||'')+value;}
    appendChild(el){this.children.push(el);return el;}append(...els){els.forEach(el=>this.appendChild(el));}
    replaceChildren(...els){this.children=[];this.append(...els);}showModal(){this.open=true;}close(){this.open=false;}
    addEventListener(name,fn){(this.listeners[name]??=[]).push(fn);}
    emit(name,event){return Promise.all((this.listeners[name]||[]).map(fn=>fn(event)));}
    focus(){}setAttribute(key,value){this.attrs[key]=value;}getAttribute(key){return this.attrs[key]??null;}removeAttribute(key){delete this.attrs[key];}
    querySelector(){return new Element();}querySelectorAll(){return [];}getContext(){return {};}
    getBoundingClientRect(){return {width:1440,height:900,top:0,bottom:900,left:0,right:1440};}
    getTotalLength(){return 1000;}animate(frames,options){this.animation={frames,options};}
  }
  const nodes=new Map(),element=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
  const document={getElementById:element,createElement:()=>new Element(),createElementNS:(_,tag)=>Object.assign(new Element(),{tagName:tag}),querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},body:new Element()};
  class FixedDate extends Date{constructor(...args){super(...(args.length?args:[Date.parse(date)]));}static now(){return Date.parse(date);}}
  const ctx={document,window:{addEventListener(){},devicePixelRatio:1},Date:FixedDate,localStorage:{getItem(){return null;},setItem(){}},setTimeout(){},setInterval(){},requestAnimationFrame(){},queueMicrotask:fn=>fn(),console,
    Chart:function(el,config){this.config=config;this.data=config.data;this.destroy=()=>{};this.update=()=>{};this.resize=()=>{};},input:feed.rows.map(r=>r.map(String)),fixtureStartDates:shared.startDates,capture:{},confirm:()=>true,prompt:()=>null};
  ctx.openPulseModal=id=>{element(id).showModal();element(id).classList.add('open');};ctx.closePulseModal=id=>{element(id).close();element(id).classList.remove('open');};
vm.createContext(ctx);const run=code=>vm.runInContext(code,ctx),json=code=>JSON.parse(run('JSON.stringify('+code+')'));
  const scripts=[...source.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]);scripts.forEach(s=>new vm.Script(s));
  if(source.includes('src="pulse-payroll.js')){
    run(asset('pulse-payroll.js'));ctx.PulsePayroll=ctx.window.PulsePayroll;
  }
  if(/src="pulse-plans\.js(?:\?|")/.test(source)){
    for(const name of ['pulse-plans.js','pulse-plan-store.js','pulse-plans-view.js'])run(asset(name));
    ctx.PulsePlans=ctx.window.PulsePlans;
    ctx.PulsePlanStore=ctx.window.PulsePlanStore;
    if(source.includes('src="pulse-motivation.js')){run(asset('pulse-motivation.js'));ctx.PulseMotivation=ctx.window.PulseMotivation;}
    if(source.includes('src="pulse-motivation-view.js'))run(asset('pulse-motivation-view.js'));
    // These fixtures replace the network. Dedicated release tests exercise the actual manifest and writer check.
    ctx.window.PulseRelease={checkWriter(){},async beforeWrite(){}};
  }
  run(scripts.find(s=>s.includes('const SHEET_ID')));
  let main=scripts.find(s=>s.includes('function renderDynVolume')).replace(/\ninit\(\);\s*$/,'');
  main=main.replace('  // Топ-метрики',`  capture={totalDeals,totalSum,totalZP,totalMeetings,totalSameDayDeals,totalAvg,meetingCoverage,
    plan:{...PLAN,total:PLAN_TOTAL},channels:{meetDir,dealDir,sdDir},managers:mopResults.map(({name,d,conv,zp,bd})=>({name,d,conv,zp,bd}))};
  // Топ-метрики`);
  run(main);run('settings.startDates={...fixtureStartDates};allRows=adaptPulseRows(input);allMops=[...new Set(allRows.filter(isStatRow).map(r=>r[COL.responsible]))];');
  return {run,json,element,nodes};
}
// Shared acceptance tests compare the factual series even when charts present different date windows.
function dailyFacts(app){
  return app.json(`(()=>{
    const ym=(y,m)=>y+'-'+String(m).padStart(2,'0');
    const months=new Set(periodMonths().map(({y,m})=>ym(y,m)));
    const dates={};
    for(const row of filteredStatRows()){
      const name=row[COL.responsible];
      if(!isPaidRow(row)||isTechMop(name)||(activeMop?name!==activeMop:!selectedMops.has(name)))continue;
      const date=parseDate(row[COL.datePaid]);
      if(!date||!months.has(ym(date.getFullYear(),date.getMonth()+1)))continue;
      const day=dateKey(date),group=row._group||'Прочие услуги';
      const dayGroups=dates[day]??={};const p=dayGroups[group]??=[0,0,0];
      p[0]++;p[1]+=parseSum(row[COL.sum]);if(row._agentId)p[2]++;
    }
    const rendered=singlePeriodMonth()?myChartDaily.data.datasets.filter(d=>d.label==='Накоплено'||
      d.type==='bar'&&(!segmentFilters.groups.size||segmentFilters.groups.has(d.label))).map(d=>[d.label,d.data]):null;
    return {dates,rendered};
  })()`);
}
// The old tooltip printed JavaScript null as a percentage when a channel had no meetings.
function translateEmptyConversion(managers){
  for(const {bd} of managers)for(const row of bd){
    if((row.label==='Конв. #1'&&row.formula==='null% < 15% (порог) = 0')||
       (row.label==='Конв. #2-4'&&row.formula==='null% < 45% (порог) = 0'))row.formula='Нет встреч = 0';
  }
}
module.exports={dashboard,dailyFacts,translateEmptyConversion};
