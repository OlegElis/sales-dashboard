const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('dashboard.html','utf8');
const archive='out/plans-audit-20261129/feed-20261127.json';
if(!process.env.PULSE_FEED&&fs.existsSync(archive))process.env.PULSE_FEED=archive;
const {dashboard}=require('./dashboard_fixture');
const {run,json,element}=dashboard(html);
const reset='Object.values(segmentFilters).forEach(s=>s.clear());activeYears.clear();activeYear=2026;activeMonths=new Set([11]);activeDay=null;activeMop=null;selectedMops=new Set(allMops);';
run(reset+'render();');
assert.equal(element('board-deals').textContent,100);assert.equal(element('board-deals-plan').textContent,': 100');
assert.equal(element('board-sum').textContent,'22,6');assert.equal(element('board-sum-plan').textContent,': 22,5');
assert.equal(element('board-time').textContent,2);assert.equal(element('board-result').textContent,'107');assert.equal(element('board-delta').textContent,'(+7)');
assert.equal(element('board-pace').textContent,'≈ 24,2 млн · темп 3,6 / день');assert.equal(element('board-live').hidden,false);
let model=json('heartbeatModel()');assert.equal(model.grain,'day');assert.equal(model.items.length,30);assert.equal(model.plan,100/30);
assert.equal(model.items.reduce((n,i)=>n+i.value,0),100);assert.equal(model.items[24].value,10);
assert.equal(model.items[27].today,true);assert.equal(model.items[28].future,true);assert.equal(model.items[29].future,true);
const series=json('monthSalesSeries(2026,11)');
model.items.forEach((item,i)=>assert.equal(item.value,series.dailyDeals[i+1]||0));
for(const width of [762,938,1418]){
 const step=(width+3)/30,w=step-3;
 const cells=Array.from({length:30},(_,i)=>({l:i*step,c:i*step+w/2,r:i*step+w,w}));
 const g=json('heartbeatGeometry(heartbeatModel(),'+JSON.stringify(cells)+')');
 assert.equal(g.peaks.length,28);g.peaks.forEach(([x],i)=>assert.ok(Math.abs(x-cells[i].c)<1e-7));
 assert.equal(g.peaks[24][1],14,'The maximum is 26 px above baseline 40');
 assert.equal(g.tx,cells[27].c);assert.ok(Math.abs(g.planY-(40-26/3))<1e-9);
}
assert.deepEqual(json('[dayColor(0,true),dayColor(1,true),dayColor(2,true),dayColor(4,true),dayColor(6,true),dayColor(9,false)]'),['#FF5A5A','#FF5A5A','#FFB547','#A8E07A','#4FE0B0','transparent']);
const svg=element('heartbeat-area').children[0];
assert.equal(svg.attrs.viewBox,'0 0 1440 50');
assert.equal(svg.attrs.preserveAspectRatio,'none','Printing with CSS zoom must not add SVG side margins');
assert.equal(svg.children.filter(e=>e.attrs.class==='pulse-hit').length,30);
assert.equal(svg.children.filter(e=>e.attrs.class==='pulse-hit')[24].attrs['aria-label'],'25 ноября: 10 сделок');
assert.equal(element('day-btns').children[24].attrs['aria-label'],'25 ноября: 10 сделок');
assert.deepEqual(json('[1,2,5,11,14,21,22].map(n=>daySalesTip(25,11,n).split(" ").at(-1))'),['сделка','сделки','сделок','сделок','сделок','сделка','сделки']);
const cell=Array.from({length:9},(_,i)=>({l:i*20,r:i*20+18,c:i*20+9,w:18}));
for(const peak of [10,12,15,20]){
  const values=[0,7,8,peak,0,0,0,peak,0];
  const fake={single:true,items:values.map((value,i)=>({value,today:i===7,future:i===8})),plan:110/30,strongThreshold:220/30};
  const g=json('heartbeatGeometry('+JSON.stringify(fake)+','+JSON.stringify(cell)+')');
  assert.equal(g.peaks[3][1],14);assert.equal(g.peaks[7][1],14);
  assert.deepEqual(g.labels.map(({value,record})=>[value,record]),[[8,false],[peak,true],[peak,true]]);
  assert.deepEqual(g.pauses,[9,89,109,129]);
  for(const i of [0,4,5,6])assert.ok(g.d.includes(' M'+g.bounds[i].right+' '+g.baseY),'Move over each silent day without drawing');
  assert.ok(g.track.endsWith(' H159 H178')&&!g.track.includes(' M'),'The light continues into the future');
}
// Exercise the period, calendar layout and SVG together with real day-cell coordinates.
const paint=(app,width)=>{
  const host=app.element('heartbeat-area'),cells=app.element('day-btns').children;
  const plotWidth=width-96,step=plotWidth/cells.length;
  host.getBoundingClientRect=()=>({left:42,width});
  cells.forEach((cell,i)=>{cell.getBoundingClientRect=()=>({left:42+i*step,right:42+(i+1)*step-2,width:step-2});});
  app.run('renderHeartbeat()');
  return {host,chart:host.children[0],end:plotWidth-2};
};
for(const day of [1,15,31]){
  const date='2026-12-'+String(day).padStart(2,'0')+'T12:00:00+07:00';
  const app=dashboard(html,date);
  app.run(reset+"activeMonths=new Set([12]);settings.planMonths['2026-12']={total:124};render();");
  assert.equal(app.run('heartbeatModel().waiting'),true);
  for(const width of [620,960]){
    const {host,chart,end}=paint(app,width);
    const part=cls=>chart.children.find(e=>e.attrs.class===cls);
    assert.equal(part('pulse-plan').attrs.x2,end);
    assert.equal(part('pulse-plan-label'),undefined,'The plan has a tooltip only');
    part('pulse-plan-hit').onfocus();
    const needed=Number(124/(32-day)).toFixed(1).replace('.',',');
    assert.equal(app.element('heartbeat-tip').textContent,'План 4,0 в день · нужно '+needed+' в день');
    part('pulse-plan-hit').onblur();
    assert.equal(app.element('heartbeat-tip').hidden,true);
    const light=host.children.find(n=>n.className==='pulse-comet'),sweep=light.children[0];
    assert.equal(light.style.maskImage,undefined,'The empty month only needs a narrow straight light');
    assert.equal(light.style.height,'8px');assert.equal(light.style.left,'0px','The light starts on day one even after several silent days');
    assert.equal(sweep.className,'pulse-sweep');assert.equal(parseFloat(sweep.style['--pulse-distance']),end);
    assert.ok(sweep.children[0].attrs.width<=110,'Only the short light strip moves');
    assert.equal(sweep.children[0].children.filter(n=>n.tagName==='rect'&&n.attrs.height===2.3).length,1);
    assert.equal(part('pulse-waiting').textContent,'Пульс ждёт первой сделки месяца');
    assert.ok(host.children.some(n=>n.className==='pulse-today'));
    assert.equal(part('pulse-pause').attrs.cy,28);
    if(day<31){
      assert.equal(part('pulse-future').attrs['stroke-dasharray'],undefined);
      assert.equal(part('pulse-future').attrs.stroke,'#FF8A8A');
      assert.equal(part('pulse-future').attrs.opacity,.28);assert.equal(part('pulse-future').attrs['stroke-width'],1.4);
    }else assert.equal(part('pulse-future'),undefined);
  }
  app.run("const original=allRows.find(r=>isPaidRow(r)&&!isTechMop(r[COL.responsible]));const firstDeal=Object.assign([],original);firstDeal[COL.datePaid]='01.12.2026';allRows.push(firstDeal);");
  app.run('renderHeartbeat()');
  assert.ok(!app.element('heartbeat-area').children[0].children.some(n=>n.attrs.class==='pulse-waiting'));
  app.run("segmentFilters.managers.add('absent');");
  assert.equal(app.run('heartbeatModel().waiting'),false,'A filter cannot restore the first-deal message');
  app.run(reset+'render();');
  const closed=paint(app,960);
  assert.ok(!closed.host.children.some(n=>n.className==='pulse-today'));
  assert.ok(!closed.chart.children.some(n=>['pulse-waiting','pulse-future'].includes(n.attrs.class)));
  const closedLight=closed.host.children.find(n=>n.className==='pulse-comet');
  assert.match(decodeURIComponent(closedLight.style.maskImage),/stroke-width="2.3"/);
}
run('activeMonths=new Set([12]);settings.planDefault.total=124;');
assert.equal(run('heartbeatModel().strongThreshold'),8,'Unconfigured month uses the department default');
run(reset+'settings.planDefault.total=100;render();');
run('window.matchMedia=undefined;');
run('activeDay=10;render();');assert.equal(element('board-live').hidden,true);assert.equal(element('board-deals').textContent,30);
run('selectWholeMonth();');assert.equal(element('board-live').hidden,false);assert.equal(element('board-deals').textContent,100);
run('activeMonths=new Set([10]);render();');assert.equal(element('board-live').hidden,true);assert.equal(element('board-time-label').textContent,'ВЫПОЛНЕНИЕ, %');assert.equal(element('board-result-label').textContent,'СР. ЧЕК');assert.equal(element('board-deals').textContent,129);
run('activeMonths=new Set([9,10]);render();');assert.equal(json('heartbeatModel().items').length,2);assert.equal(element('board-deals').textContent,231);
run('selectWholeYear();');
const monthOverview=json('heartbeatModel()');
assert.equal(monthOverview.grain,'month');
assert.deepEqual(monthOverview.items.map(item=>item.key),Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0')));
assert.equal(element('heartbeat-area').children[0].attrs['aria-label'],'Пульс продаж: по месяцам');
assert.equal(element('board-deals').textContent,1133);
// A missing open month makes the annual target and the adjusted target incomplete.
const year=dashboard(html,'2026-11-27T21:00:00+07:00');
year.run(reset+'selectWholeYear();');
const annualTotals=()=>year.json('[displayTotalPlan(),dealsAdjusted,scoreboardState.totalDeals,dealsForecast]');
assert.equal(year.run('getPlanForMonth(2026,12).total'),null);
assert.deepEqual(annualTotals(),[null,null,1133,1262]);
assert.equal(year.element('board-deals-plan').textContent,'план неполный');
assert.equal(year.element('m-deals-sub2').textContent,'С учётом факта: план неполный');
assert.match(year.element('daily-forecast-pill').innerHTML,/план неполный/);
assert.equal(year.element('board-delta').textContent,'');
year.run("settings.planMonths['2026-12']={total:100};render();");
assert.deepEqual(annualTotals(),[1200,1233,1133,1262]);
assert.equal(year.element('board-deals-plan').textContent,': 1200');
assert.match(year.element('daily-forecast-pill').title,/1233/);
year.run("settings.planMonths['2026-12']={total:0};render();");
assert.deepEqual(annualTotals(),[1100,1133,1133,1262],'Zero is a specified plan');
assert.equal(year.element('board-deals-plan').textContent,': 1100');
year.run("delete settings.planMonths['2026-12'];activeMonths=new Set([12]);render();");
assert.equal(year.element('board-deals-plan').textContent,'нет плана','A single month keeps its own no-plan state');
const decemberYear=dashboard(html,'2026-12-01T10:00:00+07:00');
decemberYear.run(reset+'activeMonths=new Set(Array.from({length:12},(_,i)=>i+1));render();');
assert.deepEqual(decemberYear.json('[displayTotalPlan(),dealsAdjusted,scoreboardState.incompleteAnnualPlan]'),[null,null,true],'An absent current month also makes the explicit twelve-month period incomplete');
run('activeYears=new Set([2025,2026]);render();');
const twoYears=json('heartbeatModel()');
assert.equal(twoYears.grain,'year');
assert.deepEqual(twoYears.items.map(item=>item.key),['2025','2026']);
assert.equal(twoYears.items[1].value,monthOverview.items.reduce((sum,item)=>sum+item.value,0));
assert.equal(twoYears.items[1].terminated,monthOverview.items.reduce((sum,item)=>sum+item.terminated,0));
assert.equal(twoYears.items[1].today,true);
run('selectAllYears();');
const allYears=json('heartbeatModel()');
const periodCells=element('heartbeat-months');
assert.deepEqual(allYears.items.map(item=>item.label),['2021','2022','2023','2024','2025','2026']);
assert.equal(allYears.items.reduce((sum,item)=>sum+item.value,0),run('scoreboardState.totalDeals'));
assert.equal(element('heartbeat-area').children[0].attrs['aria-label'],'Пульс продаж: по годам');
assert.match(periodCells.children.at(-1).title,/^2026 год: /);
periodCells.children.at(-1).onclick();
assert.deepEqual(json('heartbeatModel()').items,monthOverview.items,'The year cell opens its months');
periodCells.children[10].onclick();
assert.equal(element('month-nav-title').textContent,'Ноябрь');
assert.equal(element('day-btns').children.length,30,'The month cell opens its days');
run(reset+'segmentFilters.managers.add("1774");render();');assert.equal(run('heartbeatModel().items.reduce((n,i)=>n+i.value,0)'),run('scoreboardState.totalDeals'));
run(reset+'segmentFilters.products.add("ВКИ");render();');assert.equal(element('board-deals-plan').textContent,'нет плана');assert.equal(run('heartbeatModel().plan'),null);assert.equal(run('heartbeatModel().strongThreshold'),200/30);
assert.match(html,/\.pulse-sweep\{[^}]*animation:pulseSweep 5s steps\(150,end\) infinite\}/);
assert.match(html,/\.pulse-sweep>svg\{display:block\}/,'The flat SVG strip has no inline baseline gap inside its 8 px clip');
assert.match(html,/@media\(prefers-reduced-motion:reduce\)\{\s*\.pulse-comet,\.pulse-today::after\{display:none\}\s*\.pulse-sweep,\.pulse-current-month\{animation:none\}/);
// The two native image animations use a few frames, and only load for normal motion.
const indicators=fs.readFileSync('pulse-indicators.css','utf8');
assert.match(indicators,/@media \(prefers-reduced-motion: no-preference\)/);
const icons=[...indicators.matchAll(/data:image\/png;base64,([^"]+)/g)].map(m=>Buffer.from(m[1],'base64'));
assert.equal(icons.length,2);
for(const [i,icon] of icons.entries()){
  const delays=[];
  for(let pos=8;pos<icon.length;){
    const len=icon.readUInt32BE(pos),name=icon.toString('ascii',pos+4,pos+8),data=pos+8;
    if(name==='acTL')assert.equal(icon.readUInt32BE(data+4),0,'The icon repeats');
    if(name==='fcTL')delays.push(icon.readUInt16BE(data+20)/(icon.readUInt16BE(data+22)||100));
    pos+=len+12;
  }
  assert.ok(delays.length>2);assert.ok(Math.abs(delays.reduce((a,b)=>a+b,0)-[1.6,1.4][i])<1e-6);
}
assert.equal((html.match(/function renderHeartbeat\(/g)||[]).length,1);assert.doesNotMatch(html,/id="heartbeat-caption"/);
for(const cls of ['sb-row1','sb-row2','sb-primary'])assert.match(html,new RegExp('class="[^"]*'+cls));
assert.equal((html.match(/id="day-btns"/g)||[]).length,1);assert.equal((html.match(/id="header-selection"/g)||[]).length,1);
assert.doesNotMatch(html,/<input[^>]+id="id-search-input"/);assert.match(html,/function searchById/);
console.log('Scoreboard: November controls, closed/current/day/month/year/multi-year/filter modes, shared daily totals, exact pulse grid, future days and reduced-motion rule passed');

run(reset+'render();');
assert.equal(element('tile-meetings').textContent,'322');
assert.match(element('tile-conversions').innerHTML,/58 сделок \/ 239 встреч/);assert.match(element('tile-conversions').innerHTML,/24%/);
assert.match(element('tile-conversions').innerHTML,/42 сделок \/ 83 встреч/);assert.match(element('tile-conversions').innerHTML,/51%/);
assert.equal(element('tile-sameday').textContent,'⚡ 42% сделок в день встречи');assert.equal(element('tile-check-groups').textContent,'БФЛ 250 · прочие 68 тыс. ₽');
assert.match(element('tile-mix-counts').innerHTML,/БФЛ <b>87/);assert.match(element('tile-mix-counts').innerHTML,/Внесудебное <b>6/);assert.match(element('tile-mix-counts').innerHTML,/Прочие <b>7/);
assert.equal(element('tile-agents').textContent,'С агентом 48 сделок');
assert.equal(element('tile-collected-sub').textContent,'план не задан');assert.match(element('tile-collections').title,/старые договоры/);
assert.equal(element('tile-full-payments').textContent,'Полные оплаты: 7 из 100 сделок');assert.equal(element('m-fot-sub').textContent,'9 менеджеров');
run('segmentFilters.products.add("ВКИ");render();');assert.equal(element('tile-collected').textContent,'нет данных');assert.match(element('tile-conversions').innerHTML,/нет сопоставимых встреч/);
run(reset+'activeMonths.clear();render();');assert.equal(element('tile-full-payments').textContent,'Полные оплаты: 148 из 1133 сделок');
console.log('Five tiles: exact November controls, period conversion vs smoothed ranking, collections caveat, product/annual blocking passed');
