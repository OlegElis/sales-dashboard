// Standalone Chrome interaction test. The application and the private service run on loopback.
'use strict';
process.env.TZ='Asia/Novosibirsk';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const M=require('../pulse-motivation'),P=require('../pulse-plans');
const {names,stamp}=require('./motivation_fixture');
const [anna,ivan]=names,output=process.argv[2];
async function main(){
  if(output)fs.mkdirSync(output,{recursive:true,mode:0o700});
  const {site,f,server}=await require('./motivation_preview').start();
  let browser;
  try{browser=await chromium.launch({headless:true,channel:'chrome'});}
  catch(error){server.close();throw error;}
  async function visit(role){
    const ctx=await browser.newContext({viewport:{width:1520,height:960},deviceScaleFactor:1,timezoneId:'Asia/Novosibirsk',reducedMotion:'reduce',locale:'ru-RU'});
    const page=await ctx.newPage();page.setDefaultTimeout(10000);
    const errors=[],seen=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
    await page.clock.setFixedTime(new Date(stamp));
    page.on('response',response=>{
      if(response.url()===site+'/payroll'&&response.ok()){
        const body=response.json();
        body.catch(error=>errors.push(error.message));seen.push(body);
      }
    });
    await page.goto(site+'/dashboard.html?role='+role);
    await page.locator('#login-btn').click();
    try{await page.locator('#plans-button').click();}catch(e){throw Error('Вход: '+await page.locator('#login-error').textContent()+' / '+errors.join(' / ')+' / '+e.message);}
    await page.locator('#plans-dialog .salary-eye').click();
    await page.locator('[data-shift="1"]').click();
    await page.locator('[data-plan-tab="motivation"]').click();
    assert.match(await page.locator('#plans-period').innerText(),/декабрь 2026/i);
    return {page,ctx,seen,errors};
  }
  const choose=(p,n)=>p.locator('[data-person="'+n+'"]').click();
  const shot=async(p,name)=>{
    if(!output)return;
    await p.evaluate(()=>document.fonts.ready);
    await p.locator('#plans-dialog').screenshot({path:path.join(output,name+'.png'),animations:'disabled'});
  };
  async function save(page){
    const served=page.waitForResponse(r=>r.url()===site+'/payroll'&&r.request().postDataJSON()?.action==='save');
    await page.locator('#plans-save').click();
    const response=await served;assert.equal(response.status(),200);
    const value=await response.json();
    await page.waitForFunction(()=>document.getElementById('plans-status').textContent==='Сохранено');
    return value;
  }
  try{
    const owner=await visit('owner'),p=owner.page,score=p.locator('#plans-score');
    assert.equal(await p.locator('[data-person]').count(),4);
    assert.match(await score.innerText(),/ФОТ по плану/i);
    await shot(p,'01-department');
    await choose(p,anna);const salary=p.locator('[data-mot-field="salary"]');
    assert.ok(await salary.isDisabled());assert.equal(await p.locator('.mot-scenario').count(),3);
    await shot(p,'02-manager-template');
    await p.locator('[data-pay-mode="personal"]').click();await salary.fill('42000');
    const at100=await p.locator('.mot-scenario b').nth(1).innerText();
    assert.match(await p.locator('[data-person="'+anna+'"]').innerText(),/личн\./);
    assert.equal(await p.locator('#plans-save').isEnabled(),true);
    const dec=await save(p);
    assert.equal(f.writes(),1);await shot(p,'03-manager-personal');
    assert.equal(M.decode(dec.motivationGrid)['2026-12'].personal[anna].salary,42000);
    assert.equal(at100.replace(/\D/g,''),'166000');
    const initialTotal=await score.locator('.plan-pay-score strong').first().innerText();
    await p.locator('[data-pay-mode="template"]').click();assert.ok(await salary.isDisabled());
    assert.notEqual(await score.locator('.plan-pay-score strong').first().innerText(),initialTotal);
    await p.locator('[data-pay-mode="personal"]').click();await salary.fill('42000');
    await p.locator('[data-action="forward"]').click();await p.locator('#plans-through').fill('2027-02');
    await p.locator('[data-action="copy-through"]').click();
    await p.locator('[data-shift="1"]').click();await choose(p,anna);
    assert.equal(await salary.inputValue(),'42000');await salary.fill('44000');
    await p.locator('[data-shift="1"]').click();await choose(p,anna);
    assert.equal(await salary.inputValue(),'42000');
    await p.locator('[data-action="copy-previous"]').click();assert.equal(await salary.inputValue(),'44000');
    const copied=await save(p);
    const pay=M.decode(copied.motivationGrid),sales=P.decode(copied.plansGrid);
    assert.deepEqual(sales['2027-02'],sales['2026-12']);assert.equal(pay['2026-12'].personal[anna].salary,42000);
    assert.equal(pay['2027-02'].personal[anna].salary,44000);assert.equal(pay['2027-01'].personal[anna].salary,44000);
    await Promise.all(owner.seen);assert.deepEqual(owner.errors,[]);await owner.ctx.close();
    const reader=await visit('reader'),r=reader.page;await choose(r,anna);
    assert.deepEqual(await r.locator('[data-person]').evaluateAll(es=>es.map(e=>e.dataset.person)),['Отдел',anna]);
    assert.ok(await r.locator('#plans-save').isHidden());assert.ok(await r.locator('[data-mot-field="salary"]').isDisabled());
    assert.equal(await r.locator('[data-mot-field="salary"]').inputValue(),'42000');
    assert.equal(await r.locator('.mot-scenario b').nth(1).innerText(),at100);assert.ok(await r.locator('[data-pay-mode="personal"]').isDisabled());
    assert.equal(await r.locator('#plans-score .plan-pay-score strong').first().innerText(),initialTotal);
    assert.ok(reader.seen.length);for(const response of await Promise.all(reader.seen))assert.ok(!JSON.stringify(response).includes(ivan));
    await shot(r,'04-employee');
    await r.locator('#plans-dialog .modal-close').click();
    assert.equal(await r.evaluate(n=>{openZpModal(n,null,[],{},{},[]);return document.getElementById('zp-overlay').open;},ivan),false);
    assert.deepEqual(reader.errors,[]);await reader.ctx.close();
    console.log('Chrome: владелец и сотрудник, наследование, личный оклад, оба копирования, общий ФОТ и 4 вида проверены.');
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
