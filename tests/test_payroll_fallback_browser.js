'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {start}=require('./motivation_preview'),Store=require('../pulse-plan-store'),Plans=require('../pulse-plans');

async function main(){
  const env={window:{}};vm.runInNewContext(fs.readFileSync('google-access-config.js','utf8'),env);
  const {site,server,f}=await start(0,{privateService:false,loginOwner:env.window.PULSE_GOOGLE_CONFIG.ownerEmail});
  const titles=[...f.pub.keys()],planId=titles.indexOf(Store.SALES)+1;
  const tags=[{metadataId:1800000000,metadataKey:Store.MARK,metadataValue:Store.SALES,location:{sheetId:planId}}];
  const initialSalary=structuredClone(f.pub.get(Store.PAY)),errors=[],privateCalls=[];
  let writes=0,browser;
  // The fake book holds one already-managed Plans sheet. Requests go through the real Sheets writer.
  async function sheets(route,role){
    const req=route.request(),u=new URL(req.url());
    assert.equal(req.headers().authorization,'Bearer fixture-access');
    if(u.pathname.endsWith('/values:batchGet')){
      const response=await f.request({method:'GET',url:'https://sheets.googleapis.com'+u.pathname.slice('/demo-sheets'.length)+u.search});
      return route.fulfill({json:response.data});
    }
    if(req.method()==='GET')return route.fulfill({json:{sheets:titles.map((title,i)=>({
      properties:{sheetId:i+1,index:i,title},developerMetadata:title===Store.SALES?tags:[]
    }))}});
    assert.equal(role,'owner');assert.equal(req.method(),'POST');assert.ok(u.pathname.endsWith(':batchUpdate'));
    const grid=structuredClone(f.pub.get(Store.SALES)),markers=[];
    const rowValues=r=>r.values.map(c=>Object.values(c.userEnteredValue)[0]);
    for(const request of req.postDataJSON().requests){
      if(request.createDeveloperMetadata){
        const m=request.createDeveloperMetadata.developerMetadata;
        assert.equal(m.location.sheetId,planId);assert.equal(m.metadataKey,Store.VERSION);markers.push(m);
      }else if(request.updateCells){
        const {start,rows}=request.updateCells;assert.equal(start.sheetId,planId);
        rows.forEach((row,i)=>rowValues(row).forEach((value,j)=>{grid[start.rowIndex+i][start.columnIndex+j]=value;}));
      }else{
        assert.ok(request.appendCells);assert.equal(request.appendCells.sheetId,planId);grid.push(...request.appendCells.rows.map(rowValues));
      }
    }
    f.pub.set(Store.SALES,grid);tags.push(...markers);writes++;
    return route.fulfill({json:{replies:[]}});
  }
  async function enter(role){
    const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Asia/Novosibirsk',reducedMotion:'reduce'}),page=await ctx.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await ctx.route(site+'/payroll',r=>{privateCalls.push(role);return r.abort();});
    await ctx.route('**/demo-sheets/**',r=>sheets(r,role).catch(e=>{errors.push(e.message);return r.fulfill({status:500,body:e.message});}));
    await page.goto(site+'/dashboard.html?role='+role);
    await page.locator('#login-btn').click();
    await page.locator('#rtbody tr[data-name] .salary-number').first().waitFor();
    assert.equal(await page.locator('#ranking-head .salary-eye').getAttribute('aria-pressed'),'false');
    await page.locator('#ranking-head .salary-eye').click();
    await page.locator('#rtbody tr[data-name] .salary-number').first().click();
    assert.match(await page.locator('#zp-total').innerText(),/[\d\s]+₽/);
    await page.locator('#zp-overlay .modal-close').click();
    await page.locator('#plans-button').click();
    const modal=page.locator('#plans-dialog');await modal.waitFor();
    assert.ok(await modal.locator('[data-plan-tab="motivation"]').isHidden());assert.ok(await modal.locator('.salary-eye').isHidden());
    assert.equal(await modal.locator('.plan-pay-score').count(),0);
    await modal.locator('[data-shift="1"]').click();
    assert.match(await modal.locator('#plans-period').innerText(),/декабрь 2026/i);
    assert.ok(await modal.locator('[data-person]').count()>1);
    return {ctx,page,modal};
  }
  try{
    browser=await chromium.launch({channel:'chrome',headless:true});
    const owner=await enter('owner'),field=owner.modal.locator('[data-metric="collection"]');
    assert.equal(await field.inputValue(),'2700');await field.fill('3100');
    await owner.modal.locator('#plans-save').click();
    await owner.page.waitForFunction(()=>document.getElementById('plans-status').textContent==='Сохранено'&&document.getElementById('plans-save').disabled);
    assert.equal(writes,1);assert.equal(Plans.decode(Store.records(f.pub.get(Store.SALES)))['2026-12'].template.collection,3100);
    await owner.ctx.close();
    const reader=await enter('reader');
    assert.equal(await reader.modal.locator('#plans-status').innerText(),'Только просмотр');
    assert.ok(await reader.modal.locator('#plans-save').isHidden());
    assert.equal(await reader.modal.locator('[data-metric="collection"]').inputValue(),'3100');
    assert.ok(await reader.modal.locator('[data-metric="collection"]').isDisabled());
    await reader.ctx.close();
    const again=await enter('owner');assert.equal(await again.modal.locator('[data-metric="collection"]').inputValue(),'3100');await again.ctx.close();
    assert.deepEqual(f.pub.get(Store.PAY),initialSalary);assert.equal(f.writes(),0);assert.equal(writes,1);
    assert.deepEqual(privateCalls,[]);assert.deepEqual(errors,[]);
    console.log('Chrome: обе роли видят действующие планы и расчёт ЗП; владелец сохранил в прежний лист, сотрудник прочитал, повторный вход подтвердил значение. Обращений к ФОТ и ошибок консоли: 0.');
  }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
