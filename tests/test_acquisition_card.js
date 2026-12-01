// Fixed private input used for the November 30 acceptance figures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
process.env.PULSE_FEED ||= 'out/acquisition-20261130/snapshot.json';
const { dashboard, dailyFacts } = require('./dashboard_fixture');
const date = '2026-11-30T12:00:00+07:00';
const current = dashboard(fs.readFileSync('dashboard.html', 'utf8'), date);
const previous = dashboard(execFileSync('git', ['show', '9b54489:dashboard.html'], { encoding: 'utf8' }), date);
const setup = 'activeYears.clear();activeYear=2026;activeMonths=new Set([11]);activeDay=null;selectedMops=new Set(allMops);';
const keys = ['cpo', 'cpoBfl', 'cpmt'];
const normalize = s => s.replace(/\s+/g, ' ');
const display = n => normalize(n.toLocaleString('ru-RU'));

for (const app of [current, previous]) app.run(setup + 'render()');
for (const [preview, facts, estimates, changes] of [
  [false, [53500,88481,17211], [], ['−18%', '+11%', '−8%']],
  [true, [40548,46096,12730], [58969,67039,18514], ['+2%', '−15%', '+3%']]
]) {
  for (const app of [current, previous]) app.run('setUnitPreview(' + preview + ')');
  const view = current.json('unitCardContext()');
  const html = normalize(current.element('unit-cost-summary').innerHTML);
  assert.equal(view.history.length, 12);
  assert.deepEqual(view.reference.map(m => m.key), preview ?
    ['2026-08', '2026-09', '2026-10'] : ['2026-07', '2026-08', '2026-09']);
  for (const [i, key] of keys.entries()) {
    const row = html.split('data-unit-card="' + key + '"')[1].split('</button>')[0];
    assert.ok(row.includes('<strong>' + (preview ? '≈ ' + display(estimates[i]) : display(facts[i])) + '</strong>'));
    assert.ok(row.includes('>' + changes[i] + '</span>'));
    assert.equal(row.includes('class="cost-projected"'), preview);
    assert.ok(row.includes('class="cost-reference"'));
    if (preview) assert.ok(row.includes('на 30.11: <bdi>' + display(facts[i]) + '</bdi>'));
  }
  assert.equal((html.match(/data-unit-card=/g) || []).length, 3);
  assert.equal((html.match(/class="cost-fot-notice"/g) || []).length, Number(preview));
  assert.equal(html.includes('ФОТ внесён на 33%'), preview);
  assert.deepEqual(current.json('capture'), previous.json('capture'));
  assert.deepEqual(current.json('myChart.data'), previous.json('myChart.data'));
  assert.deepEqual(dailyFacts(current),dailyFacts(previous));
}

function graph(values, base, estimate) {
  const months = values.map((cpo, i) => ({ cpo, key: '2026-' + String(i + 1).padStart(2, '0'), partial: estimate !== undefined && i === values.length - 1 }));
  return current.run('unitSparkline(' + JSON.stringify(months) + ',"cpo",' + JSON.stringify(base) + ',' + JSON.stringify(estimate === undefined ? null : { values: { cpo: estimate } }) + ')');
}
const classCount = (svg, name) => svg.split('class="' + name + '"').length - 1;
const clipped = graph([10,10,16,17,10], 10);
assert.equal(classCount(clipped, 'cost-clipped'), 1, 'Only a value strictly above 1.6 × median is clipped');
assert.equal(classCount(graph([0,0,2,0], 0), 'cost-clipped'), 1);
const gaps = graph([8,null,12,3], null, 15);
assert.equal(classCount(gaps,'cost-line'), 1, 'Missing months break the grey line');
assert.equal(classCount(gaps,'cost-projected'), 1);
assert.equal(classCount(gaps,'cost-reference'), 0);
assert.ok(gaps.includes('stroke-dasharray="3 2"'));
assert.equal(classCount(graph([10,10,7], 10, null), 'cost-projected'), 0);
assert.ok(graph([null,null], null).includes('Нет данных'));
for (const values of [[0,0],[-10,-10],[-10,0,30]]) assert.doesNotMatch(graph(values,0), /NaN|Infinity/);
console.log('October and November cards, exact controls, unchanged payroll and charts, missing data, scale cap and estimate markers passed');
