// Numerical regression for a layout-only change. Data and snapshots stay in out/.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const file=process.env.PULSE_FEED||'out/plans-audit-20261129/feed-20261127.json';
const record=process.argv.includes('--record');
// Only the historical renderer can produce the original 365-day reference.
const html=record?require('node:child_process').execFileSync('git',['show','b3944ef:dashboard.html'],{encoding:'utf8'}):fs.readFileSync('dashboard.html','utf8');
const feed=JSON.parse(fs.readFileSync(file,'utf8'));
const baseline=record?null:JSON.parse(fs.readFileSync('out/cockpit/baseline.json','utf8'));
class Element{
  constructor(){this.style={setProperty(k,v){this[k]=v;}};this.dataset={};this.children=[];this.value='';this.textContent='';this.attrs={};this.classList={add(){},remove(){},toggle(){},contains(){return false;}};}
  set innerHTML(v){this._html=v;this.children=[];} get innerHTML(){return this._html||'';}
  appendChild(v){this.children.push(v);return v;} append(...v){v.forEach(x=>this.appendChild(x));}
  replaceChildren(...v){this.children=[];this.append(...v);}
  showModal(){this.open=true;} close(){this.open=false;}
  addEventListener(){} setAttribute(k,v){this.attrs[k]=v;} getAttribute(k){return this.attrs[k]??null;} removeAttribute(k){delete this.attrs[k];}
  querySelector(){return new Element();} querySelectorAll(){return [];} getContext(){return {};}
  getBoundingClientRect(){return {width:1200,height:800,top:0,bottom:800};}
}
const nodes=new Map(),element=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
const document={getElementById:element,createElement:()=>new Element(),querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},body:new Element()};
const fixed=Date.parse('2026-11-27T21:00:00+07:00');
class FixedDate extends Date{constructor(...args){super(...(args.length?args:[fixed]));}static now(){return fixed;}}
const ctx={document,window:{addEventListener(){},devicePixelRatio:1},Date:FixedDate,localStorage:{getItem(){return null;},setItem(){}},setTimeout(){},setInterval(){},requestAnimationFrame(){},console,
  Chart:function(el,config){this.config=config;this.data=config.data;this.destroy=()=>{};this.update=()=>{};this.resize=()=>{};},input:feed.rows.map(r=>r.map(String)),capture:{}};
ctx.openPulseModal=id=>{element(id).showModal();element(id).classList.add('open');};ctx.closePulseModal=id=>{element(id).close();element(id).classList.remove('open');};
vm.createContext(ctx);
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const run=s=>vm.runInContext(s,ctx);
if(html.includes('src="pulse-motivation.js')){
  for(const [name,file] of [['PulsePayroll','pulse-payroll'],['PulsePlans','pulse-plans'],['PulseMotivation','pulse-motivation']]){
    ctx[name]=ctx.window[name]=require('../'+file);
  }
  run(fs.readFileSync('pulse-plans-view.js','utf8'));
}
run(scripts.find(s=>s.includes('const SHEET_ID')));
const savedSettings=JSON.parse(fs.readFileSync('out/google-access/settings-source.json','utf8'));
ctx.fixtureStartDates=savedSettings.startDates;
run('settings.startDates={...fixtureStartDates};');
let main=scripts.find(s=>s.includes('function renderDynVolume')).replace(/\ninit\(\);\s*$/,'');
assert.ok(main.includes('  // Топ-метрики'));
main=main.replace('  // Топ-метрики',`  capture.rating={totalDeals,totalSum,totalZP,totalMeetings,totalSameDayDeals,totalAvg,meetingCoverage,
    plan:{...PLAN,total:PLAN_TOTAL},channels:{meetDir,dealDir,sdDir},
    managers:mopResults.map(({name,d,conv,zp,bd})=>({name,deals:d.deals,sum:d.sum,meetings:d.meetings||0,sameDay:d.sameDayDeals||0,
      ids:d.rows.map(r=>r[COL.id]),conv1:conv.conv1,conv24:conv.conv24,p1:conv.p1,p24:conv.p24,c1:conv.c1,c24:conv.c24,zp,components:bd.map(v=>({label:v.label,amount:v.amount}))})),
    technical:Object.entries(techMopData).map(([name,d])=>({name,deals:d.deals,sum:d.sum,meetings:d.meetings,ids:d.rows.map(r=>r[COL.id])}))};
  // Топ-метрики`);
run(main);
run(`const originalBranch=renderBranchSummary;renderBranchSummary=(deals,meetings,available)=>{capture.branches={available,rows:branchSummary(deals,meetings).map(({p1,c1,p24,c24,bfl,other,...original})=>original)};return originalBranch(deals,meetings,available);};
  // Presentation may hide series or crop months, but this comparison captures every original point.
  const originalMonthlyView=typeof monthlyViewConfig==='function'?monthlyViewConfig:null;
  if(originalMonthlyView)monthlyViewConfig=(config)=>config;
  allRows=adaptPulseRows(input);allMops=[...new Set(allRows.filter(isStatRow).map(r=>r[COL.responsible]))];`);
const cleanChart=chart=>({labels:chart.data.labels,series:chart.data.datasets.map(d=>({label:d.label,data:d.data}))});
const dailyDatasets=()=>run('myChartDaily.data.datasets');
if(!record){
  run("activeYear=2026;activeMonths=new Set([11]);activeDay=null;activeMop=null;render();");
  assert.equal(run("dailyEnabled.has('plan')"),true);
  assert.ok(!dailyDatasets().some(d=>d.layer==='plan'||d.label==='План отдела'));
  assert.match(element('daily-summary').innerHTML,/плана по выбранным группам нет/);

  assert.equal(run("dailyEnabled.has('agent')"),false);
  run("toggleDailyLayer('agent');");
  const agentSeries=dailyDatasets().find(d=>d.layer==='agent');
  assert.ok(agentSeries&&agentSeries.type==='line'&&agentSeries.yAxisID==='y'&&!agentSeries.hidden,'The agent chip must show the daily line');
  const agents=baseline.periods.november.daily.series.find(d=>d.label==='С агентом');
  assert.equal(agents.data.length,30);
  assert.deepEqual(Array.from(agentSeries.data),agents.data,'Every agent point must match the November snapshot, including the three future days');
  const novemberTarget=savedSettings.planMonths['2026-11'].total;
  assert.equal(novemberTarget,110);
  ctx.novemberTarget=novemberTarget;
  run("settings.planMonths['2026-11']={total:novemberTarget};render();");
  const planSeries=dailyDatasets().find(d=>d.layer==='plan');
  assert.ok(planSeries&&planSeries.type==='line'&&planSeries.yAxisID==='y2'&&!planSeries.hidden,'The specified plan must be a visible cumulative line');
  assert.deepEqual(Array.from(planSeries.data),Array.from({length:30},(_,i)=>Math.round(novemberTarget*(i+1)*10/30)/10));

  // The historical snapshot used the old implicit 100-deal targets for both open months.
  // Supply exactly those inputs to exercise the stored 30 plan points and the annual totals.
  run("settings.planMonths['2026-11']={total:100};settings.planMonths['2026-12']={total:100};");
}
const result={sourceHash:crypto.createHash('sha256').update(JSON.stringify(feed.rows.map(r=>r.slice(0,29)))).digest('hex'),asOf:'2026-11-27T21:00:00+07:00',periods:{}};
for(const [key,months] of [['november',[11]],['year',[]]]){
  run(`capture={};activeYear=2026;activeMonths=new Set(${JSON.stringify(months)});activeDay=null;activeMop=null;chartYears.clear();hiddenChartLines.clear();agentLine=true;chartMode='volume';render();`);
  const volume=cleanChart(run('myChart')),daily=cleanChart(run('myChartDaily'));
  const values=run('JSON.stringify({rating:capture.rating,branches:capture.branches,costs:unitCombine(selectedCostMonths()),adjusted:dealsAdjusted,forecast:dealsForecast})');
  run('renderDynConversion();');
  result.periods[key]={...JSON.parse(values),daily,volume,conversion:cleanChart(run('myChart'))};
}
const path='out/cockpit/'+(record?'baseline':'after')+'.json';
fs.mkdirSync('out/cockpit',{recursive:true});fs.writeFileSync(path,JSON.stringify(result,null,2)+'\n');
if(!record){
  // Recover the 365 historical observations through twelve individual month selections.
  const annual=Object.fromEntries(baseline.periods.year.daily.series.map(row=>[row.label,row.data]));
  const history=Object.fromEntries(['БФЛ','Внесудебное банкротство','Прочие услуги','С агентом','Накоплено'].map(label=>[label,[]]));
  let yearToDate=0;
  for(let month=1;month<=12;month++){
    run('activeMonths=new Set(['+month+']);render();');
    const rows=dailyDatasets();
    const days=new Date(2026,month,0).getDate();
    assert.deepEqual(Array.from(run('myChartDaily.data.labels')),Array.from({length:days},(_,i)=>String(i+1)));
    for(const [label,values] of Object.entries(history)){
      const row=rows.find(d=>d.label===label);
      assert.ok(row&&!row.hidden,label+' must be visible in month '+month);
      for(const value of row.data)values.push(label==='Накоплено'&&value!==null?yearToDate+value:value);
    }
    yearToDate=history['Накоплено'].filter(n=>n!==null).at(-1)??0;
  }
  for(const [label,values] of Object.entries(history)){
    assert.deepEqual(values,annual[label],label+' across all 365 dates');
  }
  assert.equal(result.periods.year.rating.plan.total,annual['План'].at(-1));
  assert.equal(result.periods.year.forecast,annual['Прогноз'].at(-1));
  run('activeMonths.clear();render();');

  // Build the expected annual view from the original daily points and the two configured plans.
  const expectedYearChart={
    labels:['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'].map(month=>month+' 26'),
    series:Object.keys(history).map(label=>{
      let start=0;
      const data=Array.from({length:12},(_,i)=>{
        const end=start+new Date(2026,i+1,0).getDate();
        const observed=annual[label].slice(start,end).filter(value=>value!==null);
        start=end;
        if(!observed.length)return null;
        return label==='Накоплено'?observed.at(-1):observed.reduce((sum,value)=>sum+value,0);
      });
      return {label,data};
    })
  };
  expectedYearChart.series.push({label:'План месяца',data:[...Array(10).fill(null),100,100]});

  // Drawing order and the daily plan caption can differ from the historical chart.
  const seriesOrder=(a,b)=>a.label.localeCompare(b.label,'ru');
  function comparable(snapshot){
    const copy=JSON.parse(JSON.stringify(snapshot));
    for(const period of Object.values(copy.periods)){
      for(const row of period.daily.series)if(row.label==='План отдела')row.label='План';
      period.daily.series.sort(seriesOrder);
    }
    return copy;
  }
  const expected=comparable(baseline);
  expectedYearChart.series.sort(seriesOrder);
  expected.periods.year.daily=expectedYearChart;
  assert.deepEqual(comparable(result),expected,'All dashboard numbers, seven November series and annual monthly points must match the historical snapshot');
}
console.log(record?'Baseline recorded':'Numerical baseline matches 1:1',JSON.stringify(Object.fromEntries(Object.entries(result.periods).map(([k,v])=>[k,{deals:v.rating.totalDeals,sum:v.rating.totalSum,meetings:v.rating.totalMeetings,payroll:v.rating.totalZP}]))));

// All five visible modes, including new group breakdowns, checked independently.
if(run('!!originalMonthlyView')){
  run('monthlyViewConfig=originalMonthlyView;activeMop=null;activeYear=2026;activeMonths=new Set([11]);activeDay=null;chartLast12=false;chartYears.clear();hiddenChartLines.clear();agentLine=true;');
  const rows=feed.rows.map(row=>Object.fromEntries(feed.headers.map((h,i)=>[h,row[i]])));
  const groups=['БФЛ','Внесудебное банкротство','Прочие услуги'],monthly={};
  for(const r of rows){
    if(!['deal','meeting'].includes(r.kind)||String(r.technical)==='1')continue;
    const k=r.date.slice(0,7),v=monthly[k]??={groups:Object.fromEntries(groups.map(g=>[g,{n:0,sum:0}])),paid:{OFB:0,AGB:0,R:0,OP:0},meet:{OFB:0,AGB:0,R:0,OP:0}};
    if(r.kind==='deal'){const g=v.groups[r.service_group]||v.groups['Прочие услуги'];g.n++;g.sum+=Number(r.amount);if(Object.hasOwn(v.paid,r.source))v.paid[r.source]++;}
    else if(Object.hasOwn(v.meet,r.source))v.meet[r.source]++;
  }
  const short=['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
  const labelToKey=label=>{const [m,y]=label.split(' ');return '20'+y+'-'+String(short.indexOf(m)+1).padStart(2,'0');};
  const snapshots={};
  const original=result.periods.november.volume;
  for(const mode of ['volume','sum','average','conversion','cost']){
    run(`setChartMode('${mode}');`);const chart=cleanChart(run('myChart'));snapshots[mode]=chart;
    assert.deepEqual(Object.keys(run('myChart.config.options.scales')),['y','x'],mode+' has exactly one value scale');
    for(const series of chart.series){
      if(mode==='volume'||mode==='cost'||series.label==='Ср. чек'||series.label==='Сумма - всего'){
        const base=original.series.find(d=>d.label===(series.label==='Сумма - всего'?'Сумма':series.label));
        assert.ok(base,'Original series '+series.label);assert.deepEqual(Array.from(series.data),Array.from(base.data));continue;
      }
      chart.labels.forEach((label,i)=>{
        const v=monthly[labelToKey(label)];let expected;
        if(mode==='sum')expected=v.groups[series.label].sum/1000000;
        if(mode==='average'){const g=v.groups[series.label.replace('Средний чек - ','')];expected=g.n?Math.round(g.sum/g.n/1000):null;}
        if(mode==='conversion'){const dirs=series.label==='OFBFL'?['OFB']:series.label==='AG/R/OP'?['AGB','R','OP']:['OFB','AGB','R','OP'];const meets=dirs.reduce((n,k)=>n+v.meet[k],0),deals=dirs.reduce((n,k)=>n+v.paid[k],0);expected=meets?Math.round(deals/meets*100):null;}
        assert.equal(series.data[i],expected,mode+' '+series.label+' '+label);
      });
    }
    run('chartLast12=true;renderChart();');const recent=cleanChart(run('myChart'));
    assert.ok(recent.labels.every(label=>labelToKey(label)>='2025-12'&&labelToKey(label)<='2026-11'),mode+' last 12 calendar months');
    run('chartLast12=false;chartYears=new Set([2024,2025]);renderChart();');
    assert.ok(Array.from(run('myChart.data.labels')).every(label=>['2024','2025'].includes(labelToKey(label).slice(0,4))),mode+' year filter');
    run('chartYears.clear();');
  }
  fs.writeFileSync('out/cockpit/modes.json',JSON.stringify(snapshots,null,2)+'\n');
  console.log('Five modes: original points and new breakdowns match; one scale, 12-month and year selection passed');
}
