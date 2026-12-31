// Run with: node --test
//
// Twelve month columns plus six metadata ones do not fit a screen, so the
// breakdown scrolls sideways and the recent months — the ones anyone is
// actually looking at — are the ones off the right edge.
//
// Hiding the older months fixed the width but changed what Total meant: the
// column became "the months on screen", so a row's total no longer matched
// what the app has cost. Compacting instead adds the older months into one
// Earlier column. The table narrows, Total still means the whole history, and
// no money leaves the screen.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// 14 months, so a 12-month window actually bites.
const MONTHS = ['2025-10','2025-11','2025-12','2026-01','2026-02','2026-03','2026-04',
                '2026-05','2026-06','2026-07','2026-08','2026-09','2026-10','2026-11'];

function win(months) {
  const a = html.indexOf('const MONTH_WINDOW = 12;');
  const b = html.indexOf('function renderWindowSel(){', a);
  assert.ok(a > -1 && b > a, 'the window state must sit where the test expects');
  return new Function(`
    const ALL_MONTHS = ${JSON.stringify(months)};
    ${html.slice(a, b)}
    ; return { shownMonths, earlierMonths, earlierTotal, windowedTotal, monthMode,
               setWindow: v => { monthWindow = v; } };`)();
}

// A row costing 100 a month for all 14 months, plus a 200 charge whose month
// the sheet did not give.
const row = () => { const g = { total: 1600 }; MONTHS.forEach(m => g[m] = 100); return g; };

test('compacting leaves the last N months and folds the rest into Earlier', () => {
  const W = win(MONTHS); W.setWindow('c3');
  assert.deepStrictEqual(W.shownMonths(), ['2026-09','2026-10','2026-11']);
  assert.strictEqual(W.earlierMonths().length, 11);
  assert.strictEqual(W.earlierMonths()[0], '2025-10', 'Earlier starts at the oldest month on record');
  assert.strictEqual(W.earlierTotal(row()), 1100, 'eleven months at a hundred');
});

test('compacting does not change what a row costs', () => {
  // The whole point: narrowing the table must not move a figure. Every
  // compact window gives the same Total as showing every month, and that
  // total includes a charge whose month could not be read.
  const W = win(MONTHS);
  W.setWindow('0');
  const all = W.windowedTotal(row(), W.shownMonths());
  assert.strictEqual(all, 1600);
  for (const v of ['c12','c6','c3']) {
    W.setWindow(v);
    assert.strictEqual(W.windowedTotal(row(), W.shownMonths()), all, v + ' must total the same');
  }
});

test('Earlier plus the months on screen is the whole history of dated charges', () => {
  const W = win(MONTHS); W.setWindow('c6');
  const g = row();
  const shown = W.shownMonths().reduce((s,m) => s + g[m], 0);
  assert.strictEqual(W.earlierTotal(g) + shown, 1400, 'the 200 undated charge is the only difference');
});

test('hiding still narrows the Total to the months on screen', () => {
  // The older behaviour is kept, for anyone who wants only the recent months
  // with nothing else on the row.
  const W = win(MONTHS); W.setWindow('h3');
  assert.deepStrictEqual(W.earlierMonths(), [], 'nothing is folded in');
  assert.strictEqual(W.windowedTotal(row(), W.shownMonths()), 300, 'three months at a hundred');
});

test('a window wider than the record folds nothing in', () => {
  const W = win(MONTHS.slice(-5)); W.setWindow('c12');
  assert.deepStrictEqual(W.earlierMonths(), []);
  assert.strictEqual(W.shownMonths().length, 5);
  assert.strictEqual(W.windowedTotal(row(), W.shownMonths()), 1600, 'still the row total');
});

test('a choice stored by the older build is still understood', () => {
  // It stored a bare number — 12 for the window, 0 for everything.
  assert.match(html, /\/\^\\d\+\$\//, 'the stored value must be sniffed for the old numeric form');
  assert.ok(/MONTH_WINDOW_KEY[^]{0,400}\\d\+[^]{0,200}'c'/.test(html),
    'an old 12 must come back as a compact window, not break the control');
});

test('the footer grand total follows the same rule', () => {
  const a = html.indexOf('function breakdownTotals(rows, months');
  const b = html.indexOf('\nfunction ', a + 10);
  const breakdownTotals = new Function(`
    const ALL_MONTHS = ${JSON.stringify(MONTHS)};
    ${html.slice(a, b)}
    ; return breakdownTotals;`)();
  const g = row();
  // Compacting: the whole history, because Earlier is on screen too.
  assert.strictEqual(breakdownTotals([g], MONTHS.slice(-3), true).grand, 1600);
  // Hiding: the three months on screen.
  assert.strictEqual(breakdownTotals([g], MONTHS.slice(-3), false).grand, 300);
});

test('the Earlier column is in the header, and only when something is in it', () => {
  const a = html.indexOf('function renderHead(){');
  const head = html.slice(a, html.indexOf('\nfunction ', a + 10));
  assert.match(head, /earlierMonths\(\)/, 'the header must ask whether anything is folded in');
  assert.match(head, /'_earlier'/, 'and give the column a key, so it can be sorted by');
  assert.match(head, /Earlier/);
});

test('Total keeps its plain name when Earlier is on screen', () => {
  // "Total · 3 mo" is a warning that the column is not the whole story.
  // Compacted, it is, so the warning would be a lie.
  const a = html.indexOf('function renderHead(){');
  const head = html.slice(a, html.indexOf('\nfunction ', a + 10));
  assert.ok(/windowed\s*=\s*months\.length < ALL_MONTHS\.length && !earlierMonths\(\)\.length/.test(head),
    'a compacted table is not a windowed one');
});

test('the export carries the Earlier column too', () => {
  const a = html.indexOf("$('#exportBtn').onclick");
  const ex = html.slice(a, html.indexOf('\n};', a));
  assert.match(ex, /earlier/i, 'a spreadsheet whose row does not add up is worse than the table');
});

test('the control is a menu of both behaviours', () => {
  assert.match(html, /id="fMonths"/);
  const a = html.indexOf('function renderWindowSel(){');
  const sel = html.slice(a, html.indexOf('\nfunction ', a + 10));
  assert.match(sel, /optgroup/, 'compacting and hiding are different things and must be labelled so');
  assert.match(sel, /All \$\{n\} months/, 'and say how many "all" is');
});

test('switching away from a column that is gone does not leave the order unexplained', () => {
  const a = html.indexOf("$('#fMonths').onchange");
  assert.ok(a > -1, 'the select drives the window');
  const handler = html.slice(a, html.indexOf('\n};', a));
  assert.match(handler, /_earlier/, 'sorting by Earlier must survive Earlier disappearing');
  assert.match(handler, /sortKey = 'total'/);
  assert.match(handler, /renderHead\(\);/);
  assert.match(handler, /draw\(\);/);
});

test('a window the sheet is not yet wide enough for is kept, not thrown away', () => {
  // A 12-month window over eleven months of record shows all eleven, so the
  // menu says "All". Overwriting the stored choice there would silently
  // promote the user to All months the moment the sheet grew a column.
  const a = html.indexOf('function renderWindowSel(){');
  const sel = html.slice(a, html.indexOf('\nfunction ', a + 10));
  assert.ok(/sel\.options\]\.some\(o => o\.value === monthWindow\)/.test(sel),
    'the fallback must test the options, not the select value, which is never empty');
  assert.ok(!/monthWindow = '0'/.test(sel), 'and must not rewrite the choice');
});
