// Public assertions use the requested November controls. The underlying CRM snapshot stays in out/.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
process.env.PULSE_FEED ||= 'out/daily-chart-20261201/feed-20261201.json';
const {dashboard}=require('./dashboard_fixture');
const source=fs.readFileSync('dashboard.html','utf8');
const referenceAsset=name=>execFileSync('git',['show','9e62a50:'+name],{encoding:'utf8'});
const baseline=referenceAsset('dashboard.html');
const grids=JSON.parse(fs.readFileSync(process.env.PULSE_PLAN_CONTROLS||'out/motivation-20261130/controls.json','utf8'));
const config={...require('../pulse-sheets').parseSettings(grids.settings),plansGrid:require('../pulse-plan-store').records(grids.sales),salaryGrid:require('../pulse-plan-store').records(grids.salary)};
const date='2026-12-01T12:00:00+07:00';
const app=dashboard(source,date),before=dashboard(baseline,date,{asset:referenceAsset});
// Compare the chart with the compensation mode used by this historical reference.
app.run('window.PULSE_GOOGLE_CONFIG={privatePayroll:true,payrollServiceUrl:"https://example.test/payroll"}');
const {run,json,element}=app;
for(const a of [before,app])a.run('receiveSharedSettings('+JSON.stringify(config)+');');
function choose(a,months,day=null){a.run('activeYear=2026;activeYears.clear();activeMonths=new Set('+JSON.stringify(months)+');activeDay='+day+';activeMop=null;render()');}
function business(a,compareLayout=false){
  const values=Object.fromEntries([...a.nodes].filter(([k])=>/^(m-|cd-|pn-|pp-|tile-|board-|rtbody$|forecast-caption$|daily-forecast-pill$|unit-cost-summary$|branch-table$)/.test(k)).map(([k,n])=>[k,[n.textContent,n.innerHTML,n.children.map(child=>child.innerHTML)]]));
  if(compareLayout){
    for(const id of ['tile-meetings','tile-meeting-bar','tile-deal-bar','tile-deal-count','tile-conversion-total','tile-conversions','tile-check-delta','tile-collected','tile-collected-sub','tile-collected-bar','tile-full-payments','tile-payroll-sub','tile-payroll-people','tile-agent-deals','tile-agent-share','tile-agent-conversion','tile-direct-conversion'])delete values[id];
    // Keep the earlier business comparison, removing only the added presentation.
    const normalizeRanking=html=>html.replace(/<span class="salary-private"><span>([^<]*)<\/span><\/span>/g,'$1').replaceAll(' data-salary-tip','')
      .replace(/(?:Сглаженная конверсия за текущий \+ 2 предыдущих месяца|Конверсия за (?:true|3) мес\.)/g,'Конверсия за 3 месяца')
      .replace(/(?:\n +)?<td class="r termination-cell">[^\n]*?<\/td>/g,'').replaceAll('colspan="9"','colspan="8"')
      .replace(/<span class="deal-meter-wrap">(.*?)<span class="termination-count">−\d+<\/span><\/span>/g,'$1')
      .replace(/<span class="termination-hatch" aria-hidden="true" style="--termination-share:[\d.]+%"><\/span>/g,'')
      .replace(/ · расторгнуто \d+(?=")/g,'');
    values.rtbody[1]=normalizeRanking(values.rtbody[1]);
    values.rtbody[2]=values.rtbody[2].map(normalizeRanking);
  }
  return {values,numbers:a.json('capture'),history:a.json('myChart.data')};
}
for(const [months,day] of [[[11],null],[[12],null],[[11],9],[[10,11],null],[[],null]]){
  for(const a of [before,app])choose(a,months,day);
  assert.deepEqual(business(app,true),business(before,true),'Other dashboard values, including the forecast and payroll, match the published page');
}
choose(app,[11]);
const model=()=>json('(()=>{const m=buildDailyModel();return {...m,groups:[...m.groups]};})()');
let m=model();
assert.deepEqual([m.total,m.target,m.points.length],[113,110,30]);
assert.deepEqual(m.events.map(e=>[e.kind,e.index+1]),[['record',25],['pause',22],['gap',9],['met',30]]);
assert.equal(m.points[24].total,10);assert.equal(m.points[21].total,0);
assert.deepEqual([m.points[8].cum,m.points[8].plan],[24,33]);
assert.deepEqual(m.points.map(p=>p.label),Array.from({length:30},(_,i)=>String(i+1)));
assert.ok(m.hasPrevious);assert.ok(!run('myChartDaily.data.datasets.some(d=>d.layer==="previous"||d.layer==="agent"||d.layer==="forecast")'));
const elsewhere=business(app);
const rows=JSON.parse(fs.readFileSync(process.env.PULSE_FEED,'utf8')).rows;
const technical=new Set(rows.filter(r=>String(r[14])==='1').map(r=>r[6]));
const daySales=rows.filter(r=>r[0]==='deal'&&!technical.has(r[6])&&r[3]==='2026-11-25');
const card=element('chart-day-detail'),dayDialog=element('day-overlay');
const clickDay=day=>run(`myChartDaily.config.options.onClick({},[{index:${day-1}}])`);
const checkCard=expected=>{
  assert.equal(dayDialog.open,true);
  assert.equal(card.hidden,false);
  assert.equal(element('day-meetings-section').hidden,true);
  assert.equal(element('day-deals-section').hidden,true);
  assert.equal(element('day-modal-title').textContent,'25 ноября 2026');
  assert.deepEqual([...card.innerHTML.matchAll(/data-chart-deal="(\d+)"/g)].map(match=>match[1]).sort(),expected.map(r=>String(r[1])).sort());
  assert.ok(card.innerHTML.includes(`id="chart-day-deals">${expected.length}<`));
  const sum=expected.reduce((total,row)=>total+Number(row[4]),0);
  assert.ok(card.innerHTML.includes(sum.toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽'));
  for(const name of new Set(expected.map(row=>row[6])))assert.ok(card.innerHTML.includes('<h3>'+name+'</h3>'));
  for(const row of expected){
    assert.ok(card.innerHTML.includes(row[15]));
    assert.ok(card.innerHTML.includes(row[10]));
  }
  assert.equal(run('activeDay'),null);
};
clickDay(25);checkCard(daySales);
assert.deepEqual(business(app),elsewhere,'Inspecting a bar preserves the report period and figures');
run('closeDayModal();openDayModal(25)');
assert.equal(card.hidden,true);
assert.equal(element('day-deals-section').hidden,false);
run('closeDayModal()');
clickDay(22);assert.equal(dayDialog.open,false,'Empty days have no bar to inspect');
run('toggleDailyLayer("previous");toggleDailyLayer("agent");toggleDailyLayer("Прочие услуги");toggleDailyLayer("Внесудебное банкротство");');
m=model();assert.deepEqual([m.total,m.target],[97,90]);
const db=rows.filter(r=>r[0]==='deal'&&!technical.has(r[6])&&r[9]==='БФЛ');
function reference(key,day,agent=false){return db.filter(r=>r[3].startsWith(key+'-')&&+r[3].slice(8)<=day&&(!agent||r[25])).length;}
for(const p of m.points){
  const d=p.index+1;assert.equal(p.cum,reference('2026-11',d));assert.equal(p.previous,reference('2026-10',d));
  assert.equal(p.agents,reference('2026-11',d,true)-reference('2026-11',d-1,true));
}
assert.deepEqual(business(app),elsewhere,'Local layer toggles leave every other metric alone');
run('toggleDailyLayer("БФЛ");');assert.deepEqual(model().groups,['БФЛ']);
assert.equal(run('segmentFilters.groups.size'),0,'Local group chips preserve the global filter');
assert.ok(run('dailyTooltip(buildDailyModel(),buildDailyModel().points[8]).some(s=>s.includes("−"))'));
const bflDaySales=daySales.filter(r=>r[9]==='БФЛ');
clickDay(25);checkCard(bflDaySales);
const manager=String(bflDaySales[0][5]);
run('closeDayModal();segmentFilters.managers.add('+JSON.stringify(manager)+');render()');
clickDay(25);checkCard(bflDaySales.filter(r=>String(r[5])===manager));
run('closeDayModal();segmentFilters.managers.clear();render()');
choose(app,[11],9);
clickDay(25);assert.equal(dayDialog.open,false,'Days outside the chart cutoff have no visible sales');
choose(app,[11]);
run('setDailyGrain("month")');m=model();assert.equal(m.points.length,12);assert.equal(m.points[0].key,'2025-12');assert.equal(m.points.at(-1).key,'2026-11');
assert.equal(m.points[0].cum,db.filter(r=>r[3].startsWith('2025-')).length,'YTD includes January even outside the 12 visible months');
assert.equal(m.points[1].cum,reference('2026-01',31),'YTD restarts in January');
assert.equal(m.points.at(-1).monthPlan,90);assert.ok(run('myChartDaily.data.datasets.some(d=>d.layer==="planMonth"&&d.data.at(-1)===90)'));
run('setDailyGrain("year")');assert.deepEqual(model().points.map(p=>p.key),['2021','2022','2023','2024','2025','2026']);
run('selectDailyPoint(buildDailyModel(),3)');m=model();assert.equal(m.grain,'month');assert.equal(run('activeYear'),2024);assert.equal(m.points[0].key,'2024-01');assert.equal(m.points.at(-1).key,'2024-12');
run('selectDailyPoint(buildDailyModel(),1)');m=model();assert.equal(m.grain,'day');assert.equal(m.focus,'2024-02');assert.equal(m.points.length,29);
run('selectReportDay(9)');assert.equal(run('activeDay'),9);run('selectReportDay(9)');assert.equal(run('activeDay'),null);
choose(app,[12]);m=model();assert.ok(m.current);assert.equal(m.points.filter(p=>p.observed).length,1);assert.equal(m.points.at(-1).previous,null,'No November 31 point');
assert.equal(m.pace.total,reference('2026-12',1)*31);assert.ok(run('myChartDaily.data.datasets.some(d=>d.layer==="forecast")'));
run('selectDailyPoint(buildDailyModel(),20)');assert.equal(run('activeDay'),null,'Future day is disabled in both the chart and header');
assert.equal(dayDialog.open,false);
run('segmentFilters.groups.add("Прочие услуги");render()');assert.equal(model().total,0);assert.equal(model().target,null);
assert.match(element('daily-summary').innerHTML,/плана по выбранным группам нет/);
assert.ok(!run('myChartDaily.data.datasets.some(d=>d.layer==="plan")'));assert.doesNotMatch(element('daily-summary').innerHTML,/Выполнение/);
run('segmentFilters.groups.clear();let storedLayers=null;localStorage.setItem=(_,v)=>{storedLayers=v};localStorage.getItem=()=>storedLayers;toggleDailyLayer("events");');
assert.deepEqual(json('[...readDailyLayers()].sort()'),json('[...dailyEnabled].sort()'),'Layer selections survive storage round-trip');
run('storedLayers="[null]";');
assert.deepEqual(json('[...readDailyLayers()].sort()'),json('[...dailyGroups,"cum","plan","forecast","events","terminations"].sort()'));
console.log('Daily chart: reference figures, November events, exact day-card records, BFL 97/90, agents, prior month, forecasts, missing plans, all ticks, YTD, drill-down and layer persistence passed.');
