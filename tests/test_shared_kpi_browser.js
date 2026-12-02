'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {startShared} = require('./motivation_preview');
const {names} = require('./motivation_fixture');
const Store = require('../pulse-plan-store');
const Motivation = require('../pulse-motivation');

async function main() {
  const {site, server, f, shared} = await startShared();
  const errors = [], privateCalls = [];
  const name = names[0], output = process.argv[2];
  const salarySelector = '[data-mot-field="salary"]';
  const field = (page, key) => page.locator('[data-mot-field="'+key+'"]');
  const source = (page, key) => page.locator('[data-mot-control="'+key+'"] [data-mot-source]');
  const stored = () => Motivation.decodeShared(Store.records(f.pub.get(Store.PAY)));
  let browser;
  async function visit(role) {
    const context = await browser.newContext({locale:'ru-RU', timezoneId:'Asia/Novosibirsk',
      reducedMotion:'reduce', viewport:{width:1440, height:990}, deviceScaleFactor:1});
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
    page.on('dialog', d => d.accept());
    page.on('request', r => { if (r.url()===site+'/payroll') privateCalls.push(role); });
    await page.goto(site+'/dashboard.html?role='+role);
    await page.locator('#login-btn').click();
    await page.locator('#ranking-head .salary-eye').click();
    await page.locator('#plans-button').click();
    await page.locator('[data-plan-tab="motivation"]').click();
    return {context, page};
  }
  async function save(page) {
    const reply = page.waitForResponse(r => r.url().endsWith('/public:batchUpdate') && r.request().method()==='POST');
    await page.locator('#plans-save').click();
    assert.equal((await reply).status(), 200);
    await page.waitForFunction(() => document.getElementById('plans-status').textContent==='Сохранено');
  }
  try {
    browser = await chromium.launch({channel:'chrome', headless:true});
    const owner = await visit('owner'), p = owner.page;
    await p.locator('[data-person="'+name+'"]').click();
    const inherited = Number(await field(p,'salary').inputValue());
    assert.ok(await field(p,'salary').isDisabled());
    await p.locator('[data-pay-mode="personal"]').click();
    const entered = {salary:inherited+12000, dealAbove:6500, deals:14, avgCheck:240000};
    for (const [k,v] of Object.entries(entered)) {
      await field(p,k).fill(String(v));
      assert.equal(await source(p,k).textContent(), 'Личное значение');
    }
    assert.match(await source(p,'conv1').innerText(), /По шаблону:\s*25/);
    await save(p);
    assert.deepEqual(stored()['2026-11'].personal[name], entered);
    assert.deepEqual(shared.history, [[Store.PAY]]);
    assert.ok(await p.locator('[data-person="'+name+'"] .plan-person-badge').isVisible());
    const forecast = await p.locator('.mot-scenario b').nth(1).innerText();
    if (output) {
      fs.mkdirSync(output, {recursive:true, mode:0o700});
      await p.evaluate(() => document.fonts.ready);
      await p.getByRole('heading',{name,exact:true}).scrollIntoViewIfNeeded();
      await p.locator('#plans-dialog').screenshot({path:path.join(output,'plans-personal.png'), animations:'disabled'});
    }
    const reader = await visit('reader'), r = reader.page;
    assert.equal(await r.locator('#plans-detail h3').innerText(), name);
    assert.ok(await r.locator('#plans-save').isHidden());
    assert.equal(await r.locator('#plans-detail input:not(:disabled), #plans-detail select:not(:disabled)').count(), 0);
    const readSalary = Number(await r.locator(salarySelector).inputValue());
    assert.equal(readSalary,entered.salary);
    assert.equal(await r.locator('.mot-scenario b').nth(1).innerText(), forecast);
    const writesBefore = shared.history.length;
    const denied = await r.evaluate(async () => {
      try { await PulseAccess.saveConfigs([{title:'Параметры ЗП',base:[],next:[]}]); return ''; }
      catch (error) { return error.message; }
    });
    assert.match(denied,/владелец/i);
    const readerWrites = shared.history.length-writesBefore;
    assert.equal(readerWrites,0);
    await p.locator('[data-reset-mot-field="salary"]').click();
    assert.match(await source(p,'salary').innerText(), /По шаблону/);
    await save(p);
    assert.equal(Object.hasOwn(stored()['2026-11'].personal[name],'salary'), false);
    assert.equal(stored()['2026-11'].personal[name].dealAbove, entered.dealAbove);
    await p.locator('[data-pay-mode="template"]').click();
    await save(p);
    assert.equal(stored()['2026-11'].personal[name], undefined);
    assert.equal(Number(await field(p,'salary').inputValue()), inherited);
    assert.deepEqual(errors,[]); assert.deepEqual(privateCalls,[]);
    console.log('KPI_BROWSER '+JSON.stringify({inputFields:Object.keys(entered).length, readSalary, templateSalary:inherited,
      readerWrites, privateCalls:privateCalls.length, consoleErrors:errors.length, ownerSaves:shared.history.length}));
    await reader.context.close(); await owner.context.close();
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(e => { console.error(e); process.exitCode=1; });
