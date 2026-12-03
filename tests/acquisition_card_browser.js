// Run against a loopback server on 8137. Use the same private CRM snapshot on both sides.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const output = process.env.PULSE_CARD_OUTPUT || 'out/acquisition-20261130';
const feed = fs.readFileSync(process.env.PULSE_FEED || path.join(output, 'snapshot.json'));
const settings = fs.readFileSync('out/google-access/settings-source.json');
const site = 'http://127.0.0.1:8137';
const reference = process.env.PULSE_BASE_REF || '9b54489';
const baselineOnly = process.argv.includes('--baseline');
const controls = {
  october: [[53500, -18], [88481, 11], [17211, -8]],
  november: [[58969, 2], [67039, -15], [18514, 3]]
};

async function inspect(browser, width, revision) {
  const context = await browser.newContext({ viewport: { width, height: width === 1440 ? 900 : 1080 }, timezoneId: 'Asia/Novosibirsk' });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()+' '+entry.location().url); });
    await page.clock.setFixedTime(new Date('2026-11-30T12:00:00+07:00'));
    await context.route(url => url.origin === site && url.pathname === '/out/legacy-pulse-feed.json',
      route => route.fulfill({ contentType: 'application/json', body: feed }));
    await context.route(url => url.origin === site && url.pathname === '/out/google-access/settings-source.json',
      route => route.fulfill({ contentType: 'application/json', body: settings }));
    if (revision) {
      await context.route(url => url.origin === site && /^\/[\w-]+\.(?:js|css|html|json)$/.test(url.pathname), route => {
        const name = new URL(route.request().url()).pathname.slice(1);
        const body = execFileSync('git', ['show', revision + ':' + name], { maxBuffer: 4 * 1024 * 1024 });
        const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };
        return route.fulfill({ contentType: type[path.extname(name)], body });
      });
    }
    await page.goto(site + '/dashboard.html?preview=local');
    await page.locator('#login-btn').click();
    await page.locator('.acquisition-panel [data-unit-card="cpo"]').waitFor();
    if(!revision)await page.locator('#ranking-head .salary-eye').click();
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
        const values = [], header = [];
        while (walk.nextNode()) {
          const el = walk.currentNode.parentElement, value = walk.currentNode.textContent.trim();
          if (!/\d/.test(value) || !el || !el.checkVisibility() || el.closest('.acquisition-panel,script,style,dialog,#daily-title,#daily-summary,.stats-strip .stat-cell:first-child,.stats-strip .stat-cell:nth-child(4),.stats-strip .stat-cell:nth-child(5),#tile-check-delta,.termination-count,.termination-link,.pulse-termination-label,#mini-month-chart .mini-count,#mini-month-chart .mini-bar-labels,#month-nav,#period-desc')) continue;
          (el.closest('header.cockpit-header') ? header : values).push(value);
        }
        const tiles=document.querySelector('.stats-strip').innerText;
        const chart = c => c && [c.data.labels, c.data.datasets.map(d => [d.label, d.data])];
        const daily = chart(myChartDaily);
        for (const row of daily[1]) if (row[0] === 'План отдела') row[0] = 'План';
        daily[1].sort(([a],[b]) => a.localeCompare(b,'ru'));
        const title = document.getElementById('daily-title').textContent;
        const summary = Array.from(document.querySelectorAll('#daily-summary > span'), span => span.textContent);
        const miniSales = Array.from(document.querySelectorAll('#mini-month-chart .mini-count, #mini-month-chart .mini-bar-labels > span:first-child'), n=>n.textContent);
        const periodLabel=document.getElementById('period-desc').textContent;
        return { values, tiles, header, title, summary, monthly: chart(myChart), daily, miniSales, periodLabel };
      });
      if (!revision) {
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
    assert.deepEqual(result.october.other, result.november.other, 'Changing the cost month must preserve every other displayed value');
    const chip = page.locator('#daily-legend').getByRole('button', { name: 'С агентом', exact: true });
    assert.equal(await chip.getAttribute('aria-pressed'), 'false');
    await chip.click();
    assert.equal(await chip.getAttribute('aria-pressed'), 'true');
    const agents = await page.evaluate(() => {
      const index = myChartDaily.data.datasets.findIndex(d => d.label === 'С агентом' && d.type === 'line');
      return index >= 0 && myChartDaily.isDatasetVisible(index) ? myChartDaily.data.datasets[index].data : null;
    });
    assert.equal(agents?.length, 30, 'The agent chip must draw all 30 November points');
    assert.deepEqual(errors, [], 'Browser console');
    return { ...result, agents };
  } finally { await context.close(); }
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    for (const width of [1440, 1920]) {
      const before = await inspect(browser, width, reference);
      console.log(width, 'original [offset, width]', before.october.geometry, before.november.geometry);
      if (baselineOnly) continue;
      const acceptedHeader = await inspect(browser, width, '5a189a4');
      const after = await inspect(browser, width);
      assert.deepEqual(after.agents, before.agents, 'November daily agent deals');
      for (const period of ['october','november']) {
        const actual = after[period].other, old = before[period].other;
        assert.deepEqual(actual.values, old.values, 'Visible numbers outside the accepted header and the new daily heading');
        assert.deepEqual(actual.header, acceptedHeader[period].other.header, 'All visible header numbers from 5a189a4');
        assert.equal(actual.periodLabel, acceptedHeader[period].other.periodLabel, 'The same period moved to the navigator');
        assert.equal(old.title, 'Ноябрь 2026 (текущий)');
        assert.equal(actual.title, 'Ноябрь 2026');
        assert.deepEqual(actual.summary, ['Сделки 108 / 110','Выполнение 98,2%','Лучший день 25.11 (10)','Дней без сделок 2','Темп 3,6 / день','Прогноз на конец 108']);
        assert.deepEqual(actual.monthly, old.monthly, 'All monthly series and dates');
        assert.deepEqual(actual.miniSales, old.miniSales, 'All 14 monthly sales labels');
        assert.deepEqual(actual.daily, old.daily, 'All daily series and dates, including the full plan');
        console.log(width, period, 'verified numeric text nodes:', after[period].other.values.length, 'graph:', after[period].geometry[0]);
      }
    }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
