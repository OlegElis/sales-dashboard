'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {start}=require('./motivation_preview');
const output=process.argv[2];
async function main(){
  if(output)fs.mkdirSync(output,{recursive:true});
  const {site,server}=await start();
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',headless:true});
    const context=await browser.newContext({locale:'ru-RU',timezoneId:'Asia/Novosibirsk',reducedMotion:'reduce'});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    const login=async(p,url)=>{
      await p.goto(url);await p.locator('#login-btn').click();
      await p.locator('#rtbody tr[data-name] .salary-number').first().waitFor();
    };
    const rank=page.locator('#ranking-head .salary-eye'),modal=page.locator('#zp-overlay'),dialogEye=modal.locator('.salary-eye');
    const overlay=page.locator('#plans-dialog'),plansEye=overlay.locator('.salary-eye');
    const probed=['#rtbody .salary-track i','#zp-salary-stack span','#zp-formula-table tbody tr:not(.zp-formula-total)'];
    async function state(shown){
      assert.equal(await page.locator('body').evaluate(n=>n.classList.contains('salary-hidden')),!shown);
      const label=shown?'Скрыть зарплаты':'Показать зарплаты';
      for(const eye of [rank,dialogEye,plansEye]){
        assert.equal(await eye.getAttribute('aria-pressed'),String(shown));
        assert.equal(await eye.getAttribute('aria-label'),label);assert.equal(await eye.getAttribute('title'),label);
      }
      const raw=page.locator('#rtbody tr[data-name] .salary-number .salary-private > span').first();
      assert.equal(await raw.isVisible(),shown);
      if(!shown){
        assert.equal(await page.locator(probed.join(',')).evaluateAll(nodes=>nodes.some(n=>n.title||n.getAttribute('aria-label'))),false);
        assert.equal(await page.locator('#rtbody .salary-track i:visible').count(),0);
        const widths=await page.locator('#rtbody .salary-track:visible').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().width));
        assert.equal(new Set(widths).size,1);assert.ok(widths.length>1);
      }
    }
    const photo=async(locator,name)=>{if(output)await locator.screenshot({path:path.join(output,name+'.png'),animations:'disabled'});};
    await login(page,site+'/dashboard.html?role=owner');
    await state(false);
    for(const width of [1440,1100]){
      await page.setViewportSize({width,height:900});
      const box=page.locator('.rtable-wrap');
      await photo(box,'salary-hidden-'+width);
      await rank.click();await state(true);
      assert.match(await page.locator('#rtbody .salary-track i').first().getAttribute('title'),/₽/);
      await photo(box,'salary-visible-'+width);
      await page.emulateMedia({media:'print'});await state(true);await page.emulateMedia({media:'screen'});
      await page.locator('#rtbody tr[data-name] .salary-number').first().click();await modal.waitFor();
      assert.match(await modal.locator('#zp-total').innerText(),/₽/);
      await dialogEye.click();await state(false);
      for(const id of ['#zp-total','#zp-gap','#zp-salary-stack > span','#zp-formula-table .salary-private > span']){
        assert.equal(await modal.locator(id+':visible').count(),0,id);
      }
      assert.equal(await modal.locator('#zp-formula-table tr[title]').count(),0);
      await photo(modal.locator('.modal-frame'),'salary-dialog-hidden-'+width);
      await modal.locator('.modal-close').click();
      await page.emulateMedia({media:'print'});await state(false);await page.emulateMedia({media:'screen'});
    }
    await page.locator('#plans-button').click();await overlay.locator('[data-shift="1"]').click();
    await overlay.locator('[data-plan-tab="motivation"]').click();
    await overlay.locator('[data-person]').nth(1).click();
    const personalField=overlay.locator('[data-mot-field="salary"]');
    assert.equal(await personalField.isVisible(),false);assert.equal(await overlay.locator('.mot-scenario .salary-private > span:visible').count(),0);
    await plansEye.click();await state(true);assert.equal(await personalField.isVisible(),true);assert.equal(await overlay.locator('.mot-scenario .salary-private > span:visible').count(),3);
    await overlay.locator('.modal-close').click();
    await login(page,site+'/dashboard.html?role=owner');await state(true);
    const fresh=await context.newPage();await login(fresh,site+'/dashboard.html?role=reader');
    assert.equal(await fresh.locator('#ranking-head .salary-eye').getAttribute('aria-pressed'),'false');await fresh.close();
    await page.evaluate(()=>sessionStorage.clear());await login(page,site+'/dashboard.html?role=owner');await state(false);
    await page.addInitScript(()=>{Object.defineProperty(window,'sessionStorage',{get(){throw new DOMException('Unavailable','SecurityError');}});});
    await login(page,site+'/dashboard.html?role=owner');await state(false);await rank.click();await state(true);await rank.click();await state(false);
    assert.deepEqual(errors,[]);await context.close();
    if(output){
      const ctx=await browser.newContext({timezoneId:'Asia/Novosibirsk',locale:'ru-RU',reducedMotion:'reduce'});
      const local=await ctx.newPage();
      const feed=process.env.PULSE_TILE_FEED||'out/plans-audit-20261129/feed-20261127.json';
      await local.route('**/out/legacy-pulse-feed.json*',r=>r.fulfill({contentType:'application/json',path:feed}));
      await local.route('**/out/google-access/settings-source.json*',r=>r.fulfill({contentType:'application/json',path:'out/google-access/settings-source.json'}));
      await login(local,site+'/dashboard.html?preview=local');
      for(const width of [1440,1100]){
        await local.setViewportSize({width,height:900});const strip=local.locator('.stats-strip');
        assert.equal(await strip.locator('#tile-deal-count').innerText(),'100');assert.equal(await strip.locator('#tile-full-payments').innerText(),'Полные оплаты: 7 из 100 сделок');
        const tiles=await strip.innerText();await local.locator('#ranking-head .salary-eye').click();assert.equal(await strip.innerText(),tiles);
        await photo(strip,'tiles-27nov-'+width);
      }
      await ctx.close();
    }
    console.log('Chrome: маска, подсказки, печать, обе ширины, личные условия, сессия и отказ хранилища проверены.');
  }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
