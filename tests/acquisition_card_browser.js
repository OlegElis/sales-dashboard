// Run against a loopback server on 8137. Use the same private CRM snapshot on both sides.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const output = process.env.PULSE_CARD_OUTPUT || 'out/acquisition-20261130';
const feed = fs.readFileSync(process.env.PULSE_FEED || path.join(output, 'snapshot.json'));
const site = 'http://127.0.0.1:8137';
const reference = process.env.PULSE_BASE_REF || '9b54489';
const baselineOnly = process.argv.includes('--baseline');
const controls = {
  october: [[53500, -18], [88481, 11], [17211, -8]],
  november: [[58969, 2], [67039, -15], [18514, 3]]
};

async function inspect(browser, width, baseline) {
  const context = await browser.newContext({ viewport: { width, height: width === 1440 ? 900 : 1080 }, timezoneId: 'Asia/Novosibirsk' });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()); });
    await page.clock.setFixedTime(new Date('2026-11-30T12:00:00+07:00'));
    await context.route(url => url.origin === site && url.pathname === '/out/legacy-pulse-feed.json',
      route => route.fulfill({ contentType: 'application/json', body: feed }));
    if (baseline) {
      await context.route(url => url.origin === site && /^\/[\w-]+\.(?:js|css|html|json)$/.test(url.pathname), route => {
        const name = new URL(route.request().url()).pathname.slice(1);
        const body = execFileSync('git', ['show', reference + ':' + name], { maxBuffer: 4 * 1024 * 1024 });
        const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };
        return route.fulfill({ contentType: type[path.extname(name)], body });
      });
    }
    await page.goto(site + '/dashboard.html?preview=local');
    await page.locator('#login-btn').click();
    await page.locator('.acquisition-panel [data-unit-card="cpo"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const result = {};
    for (const [period, index] of [['october', 0], ['november', 1]]) {
      await page.locator('.unit-period-toggle button').nth(index).click();
      const card = page.locator('.acquisition-panel');
      const geometry = await card.evaluate(panel => Array.from(panel.querySelectorAll('.unit-card'), row => {
        const svg = row.querySelector('svg'), box = svg.getBoundingClientRect();
        return [Math.round(box.left - panel.getBoundingClientRect().left), Math.round(box.width)];
      }));
      const other = await page.evaluate(() => {
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const values = [];
        while (walk.nextNode()) {
          const el = walk.currentNode.parentElement, value = walk.currentNode.textContent.trim();
          if (value && /\d/.test(value) && el && !el.closest('.acquisition-panel,script,style,dialog') && el.checkVisibility()) values.push(value);
        }
        const chart = c => c && [c.data.labels, c.data.datasets.map(d => [d.label, d.data])];
        return { values, monthly: chart(myChart), daily: chart(myChartDaily) };
      });
      if (!baseline) {
        assert.equal(geometry.length, 3);
        assert.ok(geometry.every(v => String(v) === String(geometry[0])), 'graph columns must align');
        const values = await card.locator('[data-unit-card]').evaluateAll(rows => rows.map(row => {
          const number = s => +s.replace(/\u2212/g, '-').replace(/[^\d-]/g, '');
          return [number(row.querySelector('strong').textContent), number(row.querySelector('.unit-change').textContent)];
        }));
        assert.deepEqual(values, controls[period]);
        await card.screenshot({ path: path.join(output, 'cost-' + width + '-' + period + '.png'), animations: 'disabled' });
      }
      result[period] = { other, geometry };
    }
    assert.deepEqual(errors, [], 'Browser console');
    return result;
  } finally { await context.close(); }
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    for (const width of [1440, 1920]) {
      const before = await inspect(browser, width, true);
      console.log(width, 'original [offset, width]', before.october.geometry, before.november.geometry);
      if (baselineOnly) continue;
      const after = await inspect(browser, width, false);
      for (const period of Object.keys(before)) {
        assert.deepEqual(after[period].other, before[period].other, 'other dashboard values and chart series');
        console.log(width, period, 'verified numeric text nodes:', after[period].other.values.length, 'graph:', after[period].geometry[0]);
      }
    }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
