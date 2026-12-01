const fs=require('node:fs'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {dashboard,dailyFacts,translateEmptyConversion}=require('./dashboard_fixture');
const before=dashboard(cp.execFileSync('git',['show','6587d67:dashboard.html'],{encoding:'utf8'}));
const after=dashboard(fs.readFileSync('dashboard.html','utf8'));
const previousSettings=JSON.parse(fs.readFileSync('out/google-access/settings-source.json','utf8'));
const sheetSettings=require('../pulse-sheets').parseSettings(fs.readFileSync('out/google-access/settings.tsv','utf8').trimEnd().split('\n').map(r=>r.replace(/\r$/,'').split('\t')));
before.run('receiveSharedSettings('+JSON.stringify(previousSettings)+');');
after.run('receiveSharedSettings({...'+JSON.stringify(sheetSettings)+',productPlans:productPlansForFirebase('+JSON.stringify(sheetSettings.productPlans)+')});');
assert.deepEqual(after.json('settings'),before.json('settings'),'Manual settings sheet preserves every current plan and hire date');
function numbers(app,year,months,filter=''){
  app.run(`activeYear=${year};activeYears.clear();activeMonths=new Set(${JSON.stringify(months)});activeDay=null;activeMop=null;chartYears.clear();Object.values(segmentFilters).forEach(v=>v.clear());${filter}render();`);
  const result={...app.json('({metrics:capture,rows:allRows.filter(isStatRow).map(r=>[r[COL.id],r._kind,r[COL.sum]]),costs:unitCombine(selectedCostMonths()),monthly:myChart.data,finance:pulseSnapshot.finance,collections:pulseSnapshot.collections,payments:pulseSnapshot.payments})'),daily:dailyFacts(app)};
  if(app===before)translateEmptyConversion(result.metrics.managers);
  return result;
}
let checks=0;
for(let year=2021;year<=2026;year++)for(const months of [[],[10],[11]]){assert.deepEqual(numbers(after,year,months),numbers(before,year,months));checks++;}
for(const filter of ['segmentFilters.groups.add("БФЛ");','segmentFilters.agents.add("__with__");','activeMop=allMops[0];']){assert.deepEqual(numbers(after,2026,[11],filter),numbers(before,2026,[11],filter));checks++;}
console.log('All metrics, payroll, chart points, cost/finance/collections/payments match pre-change 6587d67 on the SAME current feed:',checks,'scenarios');
