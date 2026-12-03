'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {dashboard} = require('./dashboard_fixture');

const feed = JSON.parse(fs.readFileSync('out/legacy-pulse-feed.json', 'utf8'));
const meta = feed.rows.find(row => row[0] === 'meta');
assert.match(meta[16], /^28\.11\.2026 /);
const technical = new Set(feed.rows.filter(row => row[14] === '1').map(row => row[6]));
const sales = feed.rows.filter(row => row[0] === 'deal' && !technical.has(row[6]));
// The control uses CRM stages and exported sale dates, independently of dashboard state.
const terminated = sales.filter(row => ['C34:4','C34:6'].includes(row[11]));
assert.deepEqual(sales.filter(row => row[18] === 'terminated').map(row => row[1]), terminated.map(row => row[1]));
const november = sales.filter(row => row[3].startsWith('2026-11'));
const novemberTerminated = terminated.filter(row => row[3].startsWith('2026-11'));
const decemberSales = sales.filter(row => row[3].startsWith('2025-12')).length;
const decemberDays = Object.fromEntries([...new Set(terminated.filter(row => row[3].startsWith('2025-12')).map(row => row[3]))]
  .map(day => [+day.slice(-2),terminated.filter(row => row[3] === day).length]));
const janOct = Array.from({length:10}, (_,i) => terminated.filter(row => row[3].startsWith('2026-'+String(i+1).padStart(2,'0'))).length);
assert.deepEqual(janOct,[7,8,8,1,1,0,4,2,0,1]);
assert.equal(janOct.reduce((a,b)=>a+b),32);
assert.equal(november.length,106);
assert.deepEqual(novemberTerminated.map(row=>[row[3],row[9]]),[['2026-11-17','БФЛ']]);
assert.equal(decemberSales,102);
assert.deepEqual(decemberDays,{1:1,2:1,5:1,20:1,25:2,26:1,29:1,30:2});
const [novemberDeal] = novemberTerminated;
const novemberManager = novemberDeal[5];
const ref = name => execFileSync('git',['show','155b84f:'+name],{encoding:'utf8'});
const date = '2026-11-28T21:00:00+07:00';
const app = dashboard(fs.readFileSync('dashboard.html','utf8'),date,{feed});
const baseline = dashboard(ref('dashboard.html'),date,{feed,asset:ref});
const {run,json,element} = app;
const grid = JSON.parse(fs.readFileSync('out/motivation-20261130/controls.json','utf8'));
const store = require('../pulse-plan-store');
const config = {...require('../pulse-sheets').parseSettings(grid.settings),plansGrid:store.records(grid.sales),salaryGrid:store.records(grid.salary)};
for(const a of [app,baseline])a.run('receiveSharedSettings('+JSON.stringify(config)+')');

function choose(a,years,months,setup=''){
  a.run('Object.values(segmentFilters).forEach(s=>s.clear());activeMop=null;activeDay=null;activeYear='+years.at(-1)+
    ';activeYears=new Set('+JSON.stringify(years)+');activeMonths=new Set('+JSON.stringify(months)+');periodMops=[];selectedMops=new Set(allMops);'+setup+'render()');
}
const compareValues='({statistics:capture,board:scoreboardState,adjusted:dealsAdjusted,forecast:dealsForecast,history:myChart.data,daily:myChartDaily.data,ranking:salaryManagers.map(r=>[r.name,r.zp,r.bd])})';
const scopes = [
  [[2026],[11],''], [[2025],[12],''], [[2026],[1,2,10],''], [[2026],[],''], [[2025,2026],[],''],
  [[2026],[11],'segmentFilters.managers.add('+JSON.stringify(novemberManager)+');'],
  [[2026],[11],'segmentFilters.groups.add("БФЛ");'],
  [[2026],[11],'segmentFilters.services.add('+JSON.stringify(novemberDeal[10])+');'],
  [[2026],[11],'segmentFilters.products.add('+JSON.stringify(JSON.parse(novemberDeal[24])[0])+');'],
  [[2026],[11],'segmentFilters.agents.add("");'],
  [[2026],[11],'activeDay=16;'],
  [[2026],[11],'activeDay=17;']
];
let maxPayrollDifference=0;
const ranking = () => element('rtbody').children.filter(row=>row.dataset.name).map(row=>
  Number(row.innerHTML.match(/data-termination-list[^>]*>(\d+) · /)?.[1]||0));
for(const [years,months,setup] of scopes){
  const grain=years.length>1||months.length===0?'month':'day';
  choose(app,years,months,setup);
  choose(baseline,years,months,setup+'dailyGrain='+JSON.stringify(grain)+';');
  assert.equal(run('buildDailyModel().grain'),grain);
  const after=json(compareValues),before=baseline.json(compareValues);
  assert.deepEqual(after,before,'Same figures, ranks, forecasts, salaries and series as HEAD');
  for(let i=0;i<after.ranking.length;i++)maxPayrollDifference=Math.max(maxPayrollDifference,Math.abs((after.ranking[i][1]??0)-(before.ranking[i][1]??0)));
  const fact = after.statistics.managers.flatMap(m=>m.d.rows).filter(row=>terminated.some(r=>r[1]===row[0])).length;
  assert.equal(ranking().reduce((a,b)=>a+b,0),fact,'Manager column adds up to the department on each filter');
  assert.equal(!!element('terminated-sales').hidden,!fact);
}

choose(app,[2026],[11]);
assert.equal(run('capture.totalDeals'),106);
assert.equal(element('terminated-sales').textContent,'расторгнуто 1 · 0,9%');
assert.equal(ranking().reduce((a,b)=>a+b,0),1);
assert.match(element('department-deal-meter').innerHTML,/termination-hatch[\s\S]*−1/);
element('terminated-sales').onclick();
assert.equal(element('day-meetings-section').hidden,true);
assert.match(element('day-modal-sub').textContent,/Расторгнуто 1 из 106 · 0,9%/);
assert.match(element('day-deals-wrap').innerHTML,/Дата продажи[\s\S]*17\.11\.2026/);
assert.equal(element('day-deals-wrap').innerHTML.match(/<tbody><tr/g)?.length,1);
assert.equal((element('day-deals-wrap').innerHTML.match(/<tr/g)||[]).length,2);
run('closeDayModal()');
const row = element('rtbody').children.find(row=>/data-termination-list/.test(row.innerHTML) && row.dataset.name);
row.onclick({target:{closest:selector=>selector==='[data-termination-list]'}});
assert.ok(element('day-modal-title').textContent.includes(row.dataset.name));
const manager = 'salaryManagers.find(r=>r.name==='+JSON.stringify(row.dataset.name)+')';
run('closeDayModal();{const r='+manager+';openZpModal(r.name,r.zp,r.bd,r.conv,r.d,r.rows);}');
assert.match(element('zp-terminated').textContent,/Расторгнуто 1 · .*%/);
assert.match(element('zp-detail-rows').innerHTML,/termination-hatch[\s\S]*−1/);
run('closeZpModal();renderGoods();');
assert.match(element('goods-body').innerHTML,/<th>БФЛ<\/th>[\s\S]*termination-count">−1/);
assert.match(element('mini-month-chart').innerHTML,/data-month="2026-11"[^>]+продано 106, из них расторгнуто 1 \(0,9%\) - БФЛ 1, прочие 0/);

const dailyTerms = () => json('buildDailyModel("day").points.map(p=>p.terminated)');
assert.deepEqual(dailyTerms(),Array.from({length:30},(_,i)=>i===16?1:0));
assert.match(json('dailyTooltip(buildDailyModel(),buildDailyModel().points[16])').join(' '),/из них расторгнуто 1 .*БФЛ 1, прочие 0.*По месяцу продажи/);
assert.match(element('day-btns').children[16].attrs['aria-label'],/17 ноября: продано \d+, расторгнуто 1/);
assert.doesNotMatch(element('day-btns').children[17].attrs['aria-label'],/расторгнуто/);
const index = json('Object.fromEntries(chartSalesIndex(new Set(dailyGroups),"2026-11-28").months)');
assert.deepEqual(Array.from({length:10},(_,i)=>index['2026-'+String(i+1).padStart(2,'0')].terminated),janOct);
const years = json('buildDailyModel("year").points.map(p=>[p.key,p.terminated])');
assert.deepEqual(years,[['2021',0],['2022',0],['2023',1],['2024',6],['2025',90],['2026',33]]);
const byMonth = json('buildDailyModel("month").points.map(p=>[p.key,p.terminated])');
assert.deepEqual(byMonth,[['2025-12',10],...janOct.map((n,i)=>['2026-'+String(i+1).padStart(2,'0'),n]),['2026-11',1]]);
const dynamicTip = (label) => run('myChart.config.options.plugins.tooltip.callbacks.afterBody([{dataIndex:myChart.data.labels.indexOf('+JSON.stringify(label)+')}])').join(' ');
assert.match(dynamicTip('Ноя 26'),/продано 106, из них расторгнуто 1 \(0,9%\).*БФЛ 1, прочие 0/);
run('setDynGrain("year")');
assert.match(dynamicTip('2026'),/продано 1139, из них расторгнуто 33/);
run('setDynGrain("month");toggleChartLine("БФЛ")');
assert.match(dynamicTip('Ноя 26'),/из них расторгнуто 0 \(0%\)/);
run('toggleChartLine("БФЛ");');

const chartBefore = json('myChartDaily.data');
assert.equal(run('dailyEnabled.has("terminations")'),true);
run('toggleDailyLayer("terminations")');
assert.equal(run('dailyEnabled.has("terminations")'),false);
assert.deepEqual(json('myChartDaily.data'),chartBefore,'The chip cannot change any data series');
assert.doesNotMatch(json('dailyTooltip(buildDailyModel(),buildDailyModel().points[16])').join(' '),/расторгнуто/);
run('toggleDailyLayer("terminations");localStorage.getItem=k=>k.endsWith("_v1")?JSON.stringify(["БФЛ","cum","weekends"]):null;');
assert.deepEqual(json('[...readDailyLayers()]'),['БФЛ','cum','weekends','terminations']);
run('localStorage.getItem=k=>k.endsWith("_v2")?JSON.stringify(["БФЛ","cum","weekends"]):null;');
assert.deepEqual(json('[...readDailyLayers()]'),['БФЛ','cum','weekends']);

choose(app,[2025],[12]);
assert.equal(run('capture.totalDeals'),102);
assert.equal(element('terminated-sales').textContent,'расторгнуто 10 · 9,8%');
assert.deepEqual(Object.fromEntries(dailyTerms().map((n,i)=>[i+1,n]).filter(([,n])=>n)),decemberDays);
const pulseHeight=()=>Number(element('heartbeat-area').children[0].getAttribute('viewBox').split(' ')[3]);
const decemberHeight=pulseHeight();
assert.equal(decemberHeight,50);
const dips=json(`(()=>{
  const model=heartbeatModel(),cells=model.items.map((_,i)=>({l:i*24,c:i*24+10,r:i*24+20,w:20}));
  const geometry=heartbeatGeometry(model,cells);
  return {dips:geometry.dips,base:geometry.baseY,end:geometry.endX,
    tracks:geometry.dips.every(dip=>geometry.track.includes(dip.d.slice(1))),labels:geometry.labels};
})()`);
const dipCoordinates=dip=>dip.d.slice(1).split(/[ L]+/).map(Number);
assert.deepEqual(dips.dips.map(dip=>[Math.floor(dipCoordinates(dip)[0]/24)+1,dip.label]),Object.entries(decemberDays).map(([day,n])=>[+day,'−'+n]));
for(const dip of dips.dips){
  const [,, ,troughY,returnX,returnY]=dipCoordinates(dip);
  assert.ok(troughY>dips.base&&troughY+3.5<decemberHeight,'The dip and its glow fit the same viewBox');
  assert.equal(returnY,dips.base);
  assert.ok(dip.labelX>returnX&&dip.labelX+dip.labelWidth<dips.end);
}
assert.ok(dipCoordinates(dips.dips.find(dip=>dip.label==='−2'))[3]>dipCoordinates(dips.dips.find(dip=>dip.label==='−1'))[3]);
const deepDip=json('heartbeatGeometry({single:true,items:[{value:100,terminated:100}]},[{l:0,c:8,r:16,w:16}]).dips[0]');
assert.equal(dipCoordinates(deepDip)[3],46,'A larger number still leaves room for the glow');
assert.ok(deepDip.labelX+deepDip.labelWidth<16,'The final label stays inside the plot');
const labels=element('heartbeat-area').children[0].children.filter(node=>node.getAttribute('class')==='pulse-termination-label');
assert.equal(labels.length,8);
assert.ok(labels.every(label=>+label.getAttribute('y')===dips.base&&label.getAttribute('dominant-baseline')==='central'));
assert.ok(dips.labels.every(label=>label.y<dips.base));
assert.ok(dips.tracks);
choose(app,[2026],[6]);
assert.equal(element('terminated-sales').hidden,true);
assert.ok(dailyTerms().every(n=>n===0));
assert.ok(ranking().every(n=>n===0));
assert.equal(pulseHeight(),decemberHeight,'December 2025 and June 2026 use the same height');
assert.equal(run(`(()=>{const model=heartbeatModel(),cells=model.items.map((_,i)=>({l:i*24,c:i*24+10,r:i*24+20,w:20}));return heartbeatGeometry(model,cells).dips.length;})()`),0);

for(const [select,counts] of [
  ['selectWholeYear(2026)',[...janOct,novemberTerminated.length]],
  ['selectAllYears()',years.map(([,count])=>count)],
]){
  run(select);
  const [svg,comet]=element('heartbeat-area').children;
  const dips=svg.children.filter(node=>node.getAttribute('class')==='pulse-termination');
  const labels=svg.children.filter(node=>node.getAttribute('class')==='pulse-termination-label');
  const expected=counts.filter(Boolean).map(count=>'−'+count);
  assert.deepEqual(labels.map(node=>node.textContent),expected,select);
  assert.equal(dips.length,expected.length);
  assert.equal(pulseHeight(),decemberHeight);
  for(const dip of dips)assert.ok(decodeURIComponent(comet.style.maskImage).includes(dip.getAttribute('d').slice(1)),
    'The moving pulse follows each overview dip');
}

// The cap starts at the topmost segment even if the contract belongs to the lower segment.
const paint = json(`(()=>{
  const operations=[],ctx={save(){},restore(){},beginPath(){},clip(){},rect(){},moveTo(){},lineTo(){},stroke(){operations.push(['stroke',this.strokeStyle]);},
    fillRect(...v){operations.push(['fill',this.fillStyle,...v]);},fillText(v,...p){operations.push(['text',this.fillStyle,v,...p]);}};
  const element=(y,base)=>({getProps:()=>({x:20,y,base,width:18})});
  const bars=[{type:'bar',index:0,data:[element(46,90)]},{type:'bar',index:1,data:[element(20,46)]}];
  const chart={ctx,chartArea:{width:100},data:{datasets:[{stack:'sales'},{stack:'sales'}]},getSortedVisibleDatasetMetas:()=>bars};
  drawSalesBarLabels(chart,[{total:70,terminated:1}],true);
  const on=operations.splice(0);drawSalesBarLabels(chart,[{total:70,terminated:1}],false);
  return {on,off:operations};
})()`);
assert.deepEqual(paint.on.slice(0,2),[['fill','#F7C1C1',11,20,18,3],['stroke','#E24B4A']]);
assert.deepEqual(paint.on.slice(2).map(p=>p.slice(2,5)),[['−1',20,18],['70',20,7]]);
assert.deepEqual(paint.off.map(p=>p.slice(2,5)),[['70',20,18]]);
console.log('TERMINATIONS '+JSON.stringify({januaryOctober:janOct,november:[novemberTerminated.length,november.length],december:[10,decemberSales],decemberDays,years,scopes:scopes.length,maxPayrollDifference}));
