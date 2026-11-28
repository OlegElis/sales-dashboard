// Numerical regression for a layout-only change. Data and snapshots stay in out/.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const file=process.env.PULSE_FEED||'out/legacy-pulse-feed.json';
const html=fs.readFileSync('dashboard.html','utf8'),feed=JSON.parse(fs.readFileSync(file,'utf8'));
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
run(scripts.find(s=>s.includes('const SHEET_ID')));
ctx.fixtureStartDates=JSON.parse(fs.readFileSync('out/google-access/settings-source.json','utf8')).startDates;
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
const result={sourceHash:crypto.createHash('sha256').update(JSON.stringify(feed.rows.map(r=>r.slice(0,29)))).digest('hex'),asOf:'2026-11-27T21:00:00+07:00',periods:{}};
for(const [key,months] of [['november',[11]],['year',[]]]){
  run(`capture={};activeYear=2026;activeMonths=new Set(${JSON.stringify(months)});activeDay=null;activeMop=null;chartYears.clear();hiddenChartLines.clear();agentLine=true;chartMode='volume';render();`);
  const volume=cleanChart(run('myChart')),daily=cleanChart(run('myChartDaily'));
  const values=run('JSON.stringify({rating:capture.rating,branches:capture.branches,costs:unitCombine(selectedCostMonths()),adjusted:dealsAdjusted,forecast:dealsForecast})');
  run('renderDynConversion();');
  result.periods[key]={...JSON.parse(values),daily,volume,conversion:cleanChart(run('myChart'))};
}
const path='out/cockpit/'+(process.argv.includes('--record')?'baseline':'after')+'.json';
fs.mkdirSync('out/cockpit',{recursive:true});fs.writeFileSync(path,JSON.stringify(result,null,2)+'\n');
if(!process.argv.includes('--record'))assert.deepEqual(JSON.parse(JSON.stringify(result)),JSON.parse(fs.readFileSync('out/cockpit/baseline.json','utf8')),'All numbers and underlying chart points must be unchanged');
console.log(process.argv.includes('--record')?'Baseline recorded':'Numerical baseline matches 1:1',JSON.stringify(Object.fromEntries(Object.entries(result.periods).map(([k,v])=>[k,{deals:v.rating.totalDeals,sum:v.rating.totalSum,meetings:v.rating.totalMeetings,payroll:v.rating.totalZP}]))));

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
