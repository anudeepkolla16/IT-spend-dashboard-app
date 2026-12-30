// Run with: node --test
//
// A subscription the sheet says is over still has real charges behind it. The
// six analysis pages used to show those apps among the live ones with nothing
// to say they were over, so Adobe sat in "Largest increases · increases need
// review" months after it was cancelled.
//
// The split this encodes:
//
//   An ACTION list is about what to do next, so a cancelled subscription is
//   never in one, whatever the filter says — there is nothing left to review.
//
//   A HISTORICAL total is money that was really spent, so it is never silently
//   dropped. The pages hide cancelled subscriptions by default, say on the
//   scope line that they have, and let you put them back; live and cancelled
//   add up to the unfiltered figure.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function lift() {
  const a = html.indexOf('function reportData(');
  const b = html.indexOf('\nfunction drawReport(', a);
  assert.ok(a > -1 && b > a, 'reportData must sit where the test expects');
  return new Function(`
    const isCancelled = (t) => /cancel|cancl/i.test(String(t || ''));
    const isCloudAi = () => false;
    const vendNorm = (s) => String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
    const vendorOf = (n) => String(n);
    function addMonths(key, n){
      const [y, m] = String(key).split('-').map(Number);
      const i = y * 12 + (m - 1) + n;
      return Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0');
    }
    ${html.slice(a, b)}
    ; return reportData;`)();
}

const MONTHS = ['2026-09', '2026-10', '2026-11'];
const app = (name, dept, renewalDate, v) =>
  ({ name, dept, kind: 'Apps', cat: 'Monthly', renewalDate, '2026-09': v, '2026-10': v, '2026-11': v });
const PIVOT = [
  app('Google cloud', 'org', '5th of every month', 1000),
  app('Github', 'org', '9th of every month', 100),
  app('Adobe', 'Marketing', 'cancled after Oct', 37),
  app('Loom', 'Sales', 'Cancled after Sep', 13),
];
// The run-rate already drops a cancelled app, so only the live ones carry one.
const RATES = new Map([['Google cloud', { m: 1000 }], ['Github', { m: 100 }]]);
const run = (stage) => lift()('portfolio', PIVOT, MONTHS, RATES, [], '2026-11', '2026-12', '', stage);

test('hiding cancelled leaves only the live subscriptions', () => {
  const r = run('live');
  assert.deepStrictEqual(r.rows.map(x => x.g.name), ['Google cloud', 'Github']);
  assert.strictEqual(r.hidden, 2, 'and says how many it left out');
});

test('only-cancelled is the exact inverse', () => {
  const r = run('ended');
  assert.deepStrictEqual(r.rows.map(x => x.g.name), ['Adobe', 'Loom']);
});

test('the money reconciles: live plus cancelled is the unfiltered total', () => {
  // This is why the figures are not simply deleted. A page that quietly
  // dropped them would disagree with the sheet and with the Overview.
  assert.strictEqual(run('live').total + run('ended').total, run('').total);
  assert.strictEqual(run('').total, (1000 + 100 + 37 + 13) * 3);
  assert.strictEqual(run('').hidden, 0, 'nothing is hidden when nothing is filtered');
});

test('a cancelled subscription carries no run-rate into any view', () => {
  assert.strictEqual(run('ended').run, 0);
  assert.strictEqual(run('live').run, run('').run, 'so hiding them cannot change the run-rate');
});

test('every row knows whether the sheet says it is over', () => {
  const byName = new Map(run('').rows.map(r => [r.g.name, r.cancelled]));
  assert.deepStrictEqual([...byName.entries()],
    [['Google cloud', false], ['Github', false], ['Adobe', true], ['Loom', true]]);
});

test('an action list drops cancelled subscriptions whatever the filter says', () => {
  // "Largest increases" is a list of things to go and do something about.
  assert.match(html, /const rising=rows\.filter\(r=>r\.change>0&&!r\.cancelled\)/);
  assert.match(html, /const risingOut=rows\.filter\(r=>r\.change>0&&r\.cancelled\)\.length;/);
  assert.match(html, /cancelled subscription.*left out: there is nothing left to review/);
});

test('where one is shown among live rows, it is named as cancelled', () => {
  assert.match(html, /r\.cancelled\?'Cancelled · no longer charged'/);
  assert.match(html, /\(gone\?' · '\+gone\+' cancelled':''\)/, "a group says how many of its records are over");
});

test('the page says which way the filter is set, and hides them by default', () => {
  assert.match(html, /\['live','Hide cancelled'\],\['','Include cancelled'\],\['ended','Only cancelled'\]/);
  assert.match(html, /o\.selected=v===\(stageWas==null\?'live':stageWas\)/, 'hidden by default');
  assert.match(html, /scopeLine\.textContent\+=' · '\+hidden\+' cancelled subscription'/);
  assert.match(html, /scopeLine\.textContent\+=' · cancelled subscriptions only'/);
  // The department choice and the stage choice are kept apart across redraws.
  assert.match(html, /panel\.querySelector\('#rpDept'\)\?\.value/);
  assert.match(html, /panel\.querySelector\('#rpStage'\)\?\.value/);
});
