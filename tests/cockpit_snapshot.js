// Numerical regression for a layout-only change. Data and snapshots stay in out/.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const file=process.env.PULSE_FEED||'out/legacy-pulse-feed.json';
const html=fs.readFileSync('dashboard.html','utf8'),feed=JSON.parse(fs.readFileSync(file,'utf8'));
class Element{
  constructor(){this.style={};this.dataset={};this.children=[];this.value='';this.textContent='';this.attrs={};this.classList={add(){},remove(){},toggle(){},contains(){return false;}};}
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
vm.createContext(ctx);
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const run=s=>vm.runInContext(s,ctx);
run(scripts.find(s=>s.includes('const SHEET_ID')));
let main=scripts.find(s=>s.includes('function renderDynVolume')).replace(/\ninit\(\);\s*$/,'');
assert.ok(main.includes('  // Топ-метрики'));
main=main.replace('  // Топ-метрики',`  capture.rating={totalDeals,totalSum,totalZP,totalMeetings,totalSameDayDeals,totalAvg,meetingCoverage,
    plan:{...PLAN,total:PLAN_TOTAL},channels:{meetDir,dealDir,sdDir},
    managers:mopResults.map(({name,d,conv,zp,bd})=>({name,deals:d.deals,sum:d.sum,meetings:d.meetings||0,sameDay:d.sameDayDeals||0,
      ids:d.rows.map(r=>r[COL.id]),conv1:conv.conv1,conv24:conv.conv24,p1:conv.p1,p24:conv.p24,c1:conv.c1,c24:conv.c24,zp,components:bd.map(v=>({label:v.label,amount:v.amount}))})),
    technical:Object.entries(techMopData).map(([name,d])=>({name,deals:d.deals,sum:d.sum,meetings:d.meetings,ids:d.rows.map(r=>r[COL.id])}))};
  // Топ-метрики`);
run(main);
run(`const originalBranch=renderBranchSummary;renderBranchSummary=(deals,meetings,available)=>{capture.branches={available,rows:branchSummary(deals,meetings)};return originalBranch(deals,meetings,available);};
  // Presentation may hide series or crop months, but this comparison captures every original point.
  if(typeof monthlyViewConfig==='function')monthlyViewConfig=(config)=>config;
  allRows=adaptPulseRows(input);allMops=[...new Set(allRows.filter(isStatRow).map(r=>r[COL.responsible]))];`);
const cleanChart=chart=>({labels:chart.data.labels,series:chart.data.datasets.map(d=>({label:d.label,data:d.data}))});
const result={sourceHash:crypto.createHash('sha256').update(JSON.stringify(feed.rows)).digest('hex'),asOf:'2026-11-27T21:00:00+07:00',periods:{}};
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
