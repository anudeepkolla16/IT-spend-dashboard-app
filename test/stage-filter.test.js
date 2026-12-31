// Run with: node --test
//
// Eight of the sheet's apps are cancelled, and they sat in the table between
// the live ones, so reading "what are we still paying for" meant skipping
// rows by eye. The fix is a stage filter beside the department and search
// ones.
//
// The thing to get right is that hiding a row is not the same as the row not
// existing. A cancelled app's past months are real money. So the filter is
// one of the filters: it narrows the rows, the footer and the export
// together, it is announced in the chip, and it moves nothing that reads the
// whole sheet.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// The rule, lifted out of the page with its dependencies stubbed: a renewal
// cell that says "cancelled", a billing cycle in months, and today.
function rule() {
  const a = html.indexOf('function appStatus(g, rate){');
  const b = html.indexOf('function drawOverview(', a);
  assert.ok(a > -1 && b > a, 'the stage rule must sit where the test expects');
  return new Function(`
    const ALL_MONTHS = ['2026-09','2026-10','2026-11'];
    const viewMonthKey = () => '2026-11';
    const isCancelled = (t) => /cancel/i.test(String(t || ''));
    const cycleMonths = (c) => (/one\\s*-?\\s*time/i.test(String(c || '')) ? 0 : 1);
    ${html.slice(a, b)}
    ; return { appStatus, filterByStage, STAGE_FILTERS };`)();
}

const APPS = [
  { name: 'Live one',    cat: 'Monthly', renewalDate: '01/06/2027', '2026-10': 100 },
  { name: 'Gone',        cat: 'Monthly', renewalDate: 'Cancelled after Sep', '2026-09': 40 },
  { name: 'Also gone',   cat: 'Monthly', renewalDate: 'cancelled', '2026-09': 10 },
  { name: 'Quiet',       cat: 'Monthly', renewalDate: '01/06/2027', '2026-09': 25 },
  { name: 'Bought once', cat: 'One-time', renewalDate: '', '2026-10': 500 },
  { name: 'A laptop',    kind: 'Laptops', cat: 'One-time', renewalDate: 'Cancelled', '2026-10': 900 },
];
// Only "Live one" is still being charged.
const RATE = new Map([['Live one', { usdPerMonth: 100 }]]);

test('every app lands on exactly one stage', () => {
  const R = rule();
  const got = Object.fromEntries(APPS.map(g => [g.name, R.appStatus(g, RATE)[0]]));
  assert.deepStrictEqual(got, {
    'Live one': 'active',
    'Gone': 'ended',
    'Also gone': 'ended',
    'Quiet': 'lapsed',
    'Bought once': 'once',
    'A laptop': 'once',   // hardware is hardware, whatever the renewal cell says
  });
});

test('"Hide cancelled" drops the cancelled rows and keeps everything else', () => {
  const R = rule();
  const kept = R.filterByStage(APPS, 'live', RATE).map(g => g.name);
  assert.deepStrictEqual(kept, ['Live one', 'Quiet', 'Bought once', 'A laptop']);
});

test('"Active only" keeps what is actually still being charged', () => {
  const R = rule();
  assert.deepStrictEqual(R.filterByStage(APPS, 'active', RATE).map(g => g.name), ['Live one']);
});

test('"Cancelled only" is the exact inverse of hiding them', () => {
  const R = rule();
  const all = APPS.map(g => g.name);
  const live = R.filterByStage(APPS, 'live', RATE).map(g => g.name);
  const ended = R.filterByStage(APPS, 'ended', RATE).map(g => g.name);
  assert.deepStrictEqual(ended, ['Gone', 'Also gone']);
  assert.deepStrictEqual([...live, ...ended].sort(), [...all].sort());
});

test('no stage chosen returns the rows untouched, not a copy-filtered subset', () => {
  const R = rule();
  assert.strictEqual(R.filterByStage(APPS, '', RATE), APPS);
  assert.strictEqual(R.filterByStage(APPS, 'nonsense', RATE), APPS);
});

test('a laptop is never hidden by "Hide cancelled", whatever its renewal cell says', () => {
  const R = rule();
  const kept = R.filterByStage(APPS, 'live', RATE).map(g => g.name);
  assert.ok(kept.includes('A laptop'));
});

test('the control offers the stages the rule implements, and no others', () => {
  const R = rule();
  const opts = [...html.matchAll(/<select id="fStage"[^>]*>(.*?)<\/select>/gs)][0][1]
    .match(/value="([^"]*)"/g).map(v => v.slice(7, -1));
  assert.deepStrictEqual(opts, ['', 'live', 'active', 'ended']);
  assert.deepStrictEqual(Object.keys(R.STAGE_FILTERS).sort(), ['active', 'ended', 'live']);
});

test('the filter narrows the footer, the chip and the export, not just the rows', () => {
  // All four read window.PIVOTED / the local `pivoted`, which the filter
  // rebinds before any of them are built. The guard is that `filtered`, not
  // the old `(t||d||q)`, decides the footer's "matching".
  // The field, not the whole list: another filter joining it is not a regression.
  assert.ok(/const filtered = !!\([^)]*\bstage\b[^)]*\);/.test(html));
  assert.ok(/\$\{\s*filtered \? ' matching' : ''\}/.test(html));
  assert.ok(/hiddenByStage \? ` · \$\{hiddenByStage\} hidden`/.test(html));
  assert.ok(/pivoted = filterByStage\(pivoted, stage, rate\);/.test(html));
});

test('the stage never reaches PIVOT_ALL, which the whole-sheet measures read', () => {
  const i = html.indexOf('window.PIVOT_ALL = buildPivot(all, {});');
  const j = html.indexOf('pivoted = filterByStage(pivoted, stage, rate);');
  assert.ok(i > -1 && j > i, 'PIVOT_ALL must be built before, and without, the stage filter');
  assert.ok(!/PIVOT_ALL = filterByStage/.test(html));
  // By vendor reads PIVOT_ALL on purpose, so it stays whole too.
  assert.ok(/buildVendorRows\(window\.PIVOT_ALL/.test(html));
});

test('the chosen stage survives a reload, like the other filters', () => {
  assert.ok(/if \(stage\) q\.set\('stage', stage\);/.test(html));
  assert.ok(/set\('#fStage', params\.get\('stage'\) \|\| ''\);/.test(html));
  // Its presence in the redraw list, not the list's exact membership.
  assert.ok(/\[[^\]]*'#fStage'[^\]]*\]\.forEach\(s=>\$\(s\)\.onchange=draw\)/.test(html));
});
