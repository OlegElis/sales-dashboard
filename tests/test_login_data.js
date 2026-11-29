const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{dashboard}=require('./dashboard_fixture');
const html=fs.readFileSync('dashboard.html','utf8');
(async()=>{
  let cacheReads=0;
  const script=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('const SHEET_ID'));
  const context={window:{},Date,document:{getElementById(){return null;}},localStorage:{getItem(){cacheReads++;return JSON.stringify({planDefault:{total:999}});}}};
  vm.createContext(context);vm.runInContext(script,context);assert.equal(cacheReads,0,'No legacy business-settings cache before the access module starts');
  const app=dashboard(html);app.run('window.PulseAccess={ready:false,mode:"private",version:1};globalThis.dataRequests=0;globalThis.fetch=()=>{dataRequests++;throw Error("Unexpected fetch");};');
  await assert.rejects(app.run('loadData()'),/подтвердите доступ/);await app.run('init()');assert.equal(app.run('dataRequests'),0);assert.equal(app.element('day-btns').children.length,0,'No report render before access');
  app.run('document.querySelector=selector=>document.getElementById(selector);');
  app.element('#page-grid').innerHTML='empty initial report';app.element('.scoreboard-grid').innerHTML='empty initial figures';app.run('rememberProtectedMarkup();');
  app.element('#page-grid').innerHTML='private deals and finance';app.element('.scoreboard-grid').innerHTML='100 deals';app.element('zp-name').innerHTML='private salary';
  app.run('globalThis.destroyed=0;myChart={destroy(){destroyed++;}};myChartDaily={destroy(){destroyed++;}};planRoster("2026-11");planEditor.drafts={"2026-11":{private:true}};scoreboardState={private:true};clearProtectedView();');
  assert.equal(app.element('#page-grid').innerHTML,'empty initial report');assert.equal(app.element('.scoreboard-grid').innerHTML,'empty initial figures');assert.equal(app.element('zp-name').innerHTML,'');
  assert.equal(app.run('destroyed'),2);assert.equal(app.run('allRows.length'),0);assert.equal(app.run('pulseSnapshot'),null);assert.equal(app.run('scoreboardState'),null);
  assert.equal(app.run('Object.keys(planEditor.drafts).length'),0);assert.equal(app.run('rosterByMonth.size'),0);assert.equal(app.run('rosterRows'),null);assert.equal(app.run('Object.keys(ZP_PARAMS).length'),0);assert.equal(app.run('salaryManagers.length'),0);
  app.run('rememberProtectedMarkup();clearProtectedView();');assert.equal(app.element('#page-grid').innerHTML,'empty initial report','Repeated lock never caches private markup');
  console.log('Login data: no early settings cache, no unauthorised fetch/render, logout clears records/finance/settings/DOM/charts, repeated lock stays empty passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
