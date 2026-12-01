'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
process.env.PULSE_FEED||='out/plans-audit-20261129/feed-20261127.json';
const {dashboard}=require('./dashboard_fixture');
const html=fs.readFileSync('dashboard.html','utf8'),app=dashboard(html,'2026-11-27T21:00:00+07:00');
const {run,json,element}=app,read=id=>element(id).textContent;
const settings=JSON.parse(fs.readFileSync('out/google-access/settings-source.json','utf8'));
run('receiveSharedSettings('+JSON.stringify(settings)+');');
function choose(months,year=2026){
  run('Object.values(segmentFilters).forEach(s=>s.clear());activeMop=null;activeYears.clear();activeDay=null;activeYear='+year+';activeMonths=new Set('+JSON.stringify(months)+');selectedMops=new Set(allMops);render();');
}
const num=(n,dec=1)=>n.toLocaleString('ru-RU',{maximumFractionDigits:dec});
const decimal=n=>n.toLocaleString('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1});
function verify(){
  const m=json('capture'),rows=json('capture.managers.flatMap(m=>m.d.rows.map(r=>({dir:r[COL.direction],amount:parseSum(r[COL.sum]),agent:r._agentId,payment:r._payment})))');
  const meetings=m.managers.reduce((n,r)=>n+(r.d.meetings||0),0);
  const pct=(deals,met)=>met>0?Math.round(deals/met*100)+'%':'нет данных';
  const dateOK=run('periodMonths().map(v=>monthKey(v.y,v.m)).join(",")').split(',');
  const known=json('allRows.filter(r=>r._kind==="meeting"&&selectedMops.has(r[COL.responsible])&&!isTechMop(r[COL.responsible])&&matchesFilters(r)).map(r=>[dateKey(parseDate(r[COL.dateCreated])).slice(0,7),r[COL.direction],r._meetingAgent?.state])').filter(r=>dateOK.includes(r[0]));
  assert.equal(read('tile-deal-count'),num(rows.length,0));assert.equal(read('tile-meetings'),num(meetings,0));
  assert.equal(read('tile-conversion-total'),'Общая конверсия · '+pct(rows.length,meetings));
  for(const [name,dirs] of [['OFBFL',['#1']],['AG/R/OP',['#2','#3','#4']]]){
    const count=rows.filter(r=>dirs.includes(r.dir)).length,met=known.filter(r=>dirs.includes(r[1])).length;
    assert.ok(element('tile-conversions').innerHTML.includes(count+' сделок / '+met+' встреч'));
    assert.ok(element('tile-conversions').innerHTML.includes(name+' <b')&&element('tile-conversions').innerHTML.includes('>'+pct(count,met)+'</b>'));
  }
  const agents=rows.filter(r=>r.agent).length;
  assert.equal(read('tile-agent-deals'),agents+' из '+rows.length);
  assert.equal(read('tile-agent-share'),rows.length?decimal(agents/rows.length*100)+'%':'');
  for(const [mode,label,id] of [['with','С агентом','tile-agent-conversion'],['without','Без агента','tile-direct-conversion']]){
    const deals=rows.filter(r=>['#1','#2','#3','#4'].includes(r.dir)&&Boolean(r.agent)===(mode==='with')).length;
    const met=known.filter(r=>['#1','#2','#3','#4'].includes(r[1])&&r[2]===mode).length;
    assert.equal(read(id),label+' · '+pct(deals,met));
  }
  const full=rows.filter(r=>r.amount>0&&r.payment?.paid_minor>=Math.round(r.amount*100)).length;
  assert.equal(read('tile-full-payments'),'Полные оплаты: '+full+' из '+rows.length+' сделок');
  const actual=run('collectionTotal(capture.managers.map(r=>r.name),null,true).value');
  assert.equal(read('tile-collected'),num(actual,2)+' ₽');assert.equal(read('tile-collected-sub'),'план не задан');
  if(rows.length){
    const delta=(m.totalSum/rows.length-m.plan.avgCheck)/1000;
    assert.equal(read('tile-check-delta'),(delta>0?'+':'')+decimal(delta)+' тыс. ₽ к плану');
  }
  return [rows.length,meetings,agents,full,actual];
}
choose([11]);assert.deepEqual(verify(),[100,322,48,7,2190700]);
choose([]);assert.deepEqual(verify(),[1133,4126,163,148,37372447]);
choose([10,11]);verify();
choose([11]);const manager=run('capture.managers.find(r=>r.d.deals>0).name');
run('segmentFilters.managers.add(allRows.find(r=>r[COL.responsible]==='+JSON.stringify(manager)+')._managerId);render();');
assert.equal(run('capture.managers.length'),1);verify();
choose([12]);
for(const id of ['tile-deal-count','tile-meetings','tile-collected','tile-agent-deals'])assert.equal(read(id),'нет данных');
assert.equal(read('tile-full-payments'),'Полные оплаты: нет данных');
choose([11]);run('selectedMops.clear();render({preserveMops:true});');
assert.deepEqual(verify(),[0,0,0,0,0]);
choose([11]);run('segmentFilters.products.add("ВКИ");render();');
assert.equal(read('tile-meetings'),'нет данных');assert.equal(read('tile-collected'),'нет данных');
assert.equal(read('tile-agent-conversion'),'С агентом · нет данных');
choose([11]);run('segmentFilters.agents.add(capture.managers.flatMap(r=>r.d.rows).find(r=>r._agentId)._agentId);render();');
assert.equal(read('tile-agent-share'),'100,0%');assert.equal(read('tile-direct-conversion'),'Без агента · нет данных');
assert.equal(read('tile-collected'),'нет данных');
choose([11]);run('pulseSnapshot.meetingAgents.available=false;pulseSnapshot.payments.available=false;render();');
assert.equal(read('tile-agent-conversion'),'С агентом · нет данных');assert.equal(read('tile-full-payments'),'Полные оплаты: нет данных');
choose([11]);run('const samplePlan=PulsePlans.month();samplePlan.department.collection=1234.56;salesMonths["2026-11"]=samplePlan;render();');
assert.equal(read('tile-collected-sub'),'План '+num(1234560)+' ₽ · '+decimal(2190700/1234560*100)+'%');
run('salesMonths["2026-11"].department.collection=0;render();');assert.equal(read('tile-collected-sub'),'План 0 ₽');
run('activeMonths=new Set([10,11]);render();');assert.equal(read('tile-collected-sub'),'план не задан');
assert.doesNotMatch(html.match(/<section class="stats-strip[\s\S]*?<\/section>/)[0],/ФОТ|salary-private/);
console.log('Плитки на 27.11: ноябрь, год, несколько месяцев, менеджер, пустой месяц, товар и агент; пропуски в источниках, заданный и нулевой планы.');
