// Run with: node --test
//
// The sheet is one worksheet that keeps gaining month columns, so by the
// middle of 2027 "total spend" spans two years and means nothing to anyone
// reading it. A year selector in the header scopes every spend figure on
// every page to one calendar year.
//
// Two mechanisms, and the second is the one that is easy to get wrong:
//
//   build() keeps only that year's rows, so everything downstream is scoped
//   without knowing the filter exists.
//
//   viewMonthKey() moves "now" to the end of the chosen year. Run-rate is the
//   last three complete months, "vs previous month" is the last two, the
//   donut is the last twelve. Anchored to the real clock, a 2026 view opened
//   in 2027 finds none of them: every app reads "Never charged", the run-rate
//   is zero and the donut is empty, with nothing on screen saying why.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// The year block, with the real clock and the DOM stubbed out.
function lens(today, stored) {
  const a = html.indexOf("const VIEW_YEAR_KEY = 'saras.viewYear';");
  const b = html.indexOf('// Months per billing cycle', a);
  assert.ok(a > -1 && b > a, 'the year lens must sit where the test expects');
  return new Function(`
    const realMonthKey = (off) => {
      const [y, m] = ${JSON.stringify(today)}.split('-').map(Number);
      const i = y * 12 + (m - 1) + (off || 0);
      return Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0');
    };
    function addMonths(key, n){
      const [y, m] = String(key).split('-').map(Number);
      const i = y * 12 + (m - 1) + n;
      return Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0');
    }
    const localStorage = { getItem: () => ${JSON.stringify(stored || null)}, setItem(){}, removeItem(){} };
    const $ = () => null;
    ${html.slice(a, b)}
    ; return { viewMonthKey, periodLabel, inViewYear, yearIsPast, setViewYear,
               renderYearSel, closingKey, lastClosedMonth, isPartialMonth, calendarStart,
               year: () => VIEW_YEAR };`)();
}

test('with no year chosen nothing moves: "now" is the real month', () => {
  const L = lens('2027-03');
  assert.strictEqual(L.year(), '');
  assert.strictEqual(L.viewMonthKey(0), '2027-03');
  assert.strictEqual(L.viewMonthKey(-1), '2027-02');
  assert.strictEqual(L.viewMonthKey(-11), '2026-04');
  assert.strictEqual(L.periodLabel(), 'the last 12 months');
  assert.ok(L.inViewYear('2026-01') && L.inViewYear('2027-12'));
});

test('a year that has finished anchors "now" to its December', () => {
  const L = lens('2027-03', '2026');
  assert.strictEqual(L.yearIsPast(), true);
  assert.strictEqual(L.viewMonthKey(0), '2026-12');
  // The run-rate's three complete months, and the month-on-month pair.
  assert.deepStrictEqual([L.viewMonthKey(-3), L.viewMonthKey(-2), L.viewMonthKey(-1)],
    ['2026-09', '2026-10', '2026-11']);
  // A twelve-month window is then exactly the calendar year, which is the
  // figure finance is asking for.
  assert.strictEqual(L.viewMonthKey(-11), '2026-01');
  assert.strictEqual(L.periodLabel(), '2026');
});

test('the year in progress keeps the real month, so today behaves as it always did', () => {
  const L = lens('2026-11', '2026');
  assert.strictEqual(L.yearIsPast(), false);
  assert.strictEqual(L.viewMonthKey(0), '2026-11');
  assert.strictEqual(L.periodLabel(), '2026 so far');
});

test('a year still ahead is not anchored forward — nothing has happened in it yet', () => {
  const L = lens('2026-11', '2027');
  assert.strictEqual(L.yearIsPast(), false);
  assert.strictEqual(L.viewMonthKey(0), '2026-11');
});

test('the lens keeps only that year\'s months', () => {
  const L = lens('2027-03', '2026');
  assert.ok(L.inViewYear('2026-01') && L.inViewYear('2026-12'));
  assert.ok(!L.inViewYear('2027-01') && !L.inViewYear('2025-12'));
  assert.ok(!L.inViewYear('') && !L.inViewYear(undefined), 'a row with no month is not in any year');
});

test('a stored year the sheet no longer has falls back to all years', () => {
  // Otherwise every row filters away and the dashboard is blank with nothing
  // on screen saying why — which is exactly how the hidden 2027 worksheet
  // emptied it before.
  const L = lens('2027-03', '2025');
  assert.strictEqual(L.year(), '2025');
  L.renderYearSel(['2026', '2027']);
  assert.strictEqual(L.year(), '');
});

test('the row model is scoped in build(), and the year menu is not', () => {
  // The menu has to be built from every row the sheet has: from the filtered
  // rows, choosing 2026 would remove 2027 from the menu and there would be no
  // way back.
  assert.match(html, /renderYearSel\(\[\.\.\.new Set\(appRows\.map\(r => String\(r\.month\|\|''\)\.slice\(0,4\)\)\.filter\(Boolean\)\)\]\s*\n\s*\.filter\(y => y <= thisYear\)\.sort\(\)\);/);
  assert.match(html, /const all = appRows\.filter\(x => inViewYear\(x\.month\)\)\.map\(x => \(\{\.\.\.x, usd: x\.amt\}\)\);/);
  // A year made only of months still ahead has no spend to report: the tiles
  // would read $0 beside a breakdown full of budget figures.
  assert.match(html, /Only years that have begun/);
  const sel = html.indexOf('renderYearSel([...new Set(appRows');
  const filt = html.indexOf('appRows.filter(x => inViewYear(x.month))');
  assert.ok(sel > -1 && filt > sel, 'the menu is built before the rows are narrowed');
});

test('nothing but the lens itself reads the real clock', () => {
  // Every other "now" goes through viewMonthKey. A call site that escapes
  // back to realMonthKey would read the true month inside a year view and
  // quietly disagree with every figure beside it.
  const a = html.indexOf('function realMonthKey(offset){');
  const b = html.indexOf('// Months per billing cycle');
  assert.ok(a > -1 && b > a);
  const inLens = [...html.slice(a, b).matchAll(/realMonthKey\(/g)].length;
  const total = [...html.matchAll(/realMonthKey\(/g)].length;
  assert.strictEqual(inLens, 5,
    'its own definition, yearIsPast, viewMonthKey, closingKey and calendarStart');
  // The one call outside the lens picks the years to offer, which is a
  // question about the real calendar, not about the view.
  assert.strictEqual(total, inLens + 1, 'and nothing else reads the clock');
  assert.match(html, /const thisYear = realMonthKey\(0\)\.slice\(0,4\);/);
});

test('a finished year has no month still being billed', () => {
  // viewMonthKey is where the offsets are counted from, so in a finished year
  // it is that December — which would otherwise be read as the month in
  // progress: greyed in the footer, drawn dashed, and left out of the
  // run-rate's three complete months.
  const L = lens('2027-03', '2026');
  assert.strictEqual(L.viewMonthKey(0), '2026-12');
  assert.strictEqual(L.closingKey(), '2027-01');
  assert.strictEqual(L.lastClosedMonth(), '2026-12');
  assert.ok(!L.isPartialMonth('2026-12'), 'December has finished');
  // The run-rate reads the last three months of the year, not the last three
  // before its December.
  assert.deepStrictEqual([-3, -2, -1].map(n => {
    const [y, m] = L.closingKey().split('-').map(Number);
    const i = y * 12 + (m - 1) + n;
    return Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0');
  }), ['2026-10', '2026-11', '2026-12']);
});

test('with no year chosen the two anchors are the same month, as they always were', () => {
  const L = lens('2027-03');
  assert.strictEqual(L.closingKey(), '2027-03');
  assert.strictEqual(L.viewMonthKey(0), '2027-03');
  assert.strictEqual(L.lastClosedMonth(), '2027-02');
  assert.ok(L.isPartialMonth('2027-03'));
});

test('a twelve-month calendar starts where the lens is looking', () => {
  // On a year view it runs January to December of that year, not the next
  // twelve months from whatever today happens to be.
  assert.strictEqual(lens('2027-03').calendarStart(), '2027-03');
  assert.strictEqual(lens('2027-03', '2026').calendarStart(), '2026-01');
  assert.strictEqual(lens('2027-03', '2027').calendarStart(), '2027-01');
});

test('the labels stop claiming twelve months when they are showing a year', () => {
  assert.match(html, /Actual spend · \$\{VIEW_YEAR \? yearLabel\('to date'\) : 'to date'\}/);
  assert.match(html, /Spend · \$\{monthLabel\(thisKey\)\}\$\{yearIsPast\(\) \? '' : ' <span class="mtd">month to date<\/span>'\}/);
  assert.match(html, /VIEW_YEAR \? `Spend · \$\{VIEW_YEAR\}` : 'Spend · last 12 mo'/);
  assert.match(html, /over \$\{periodLabel\(\)\}\./);
  assert.match(html, /Showing \$\{VIEW_YEAR\} only · /);
});

test('a finished year offers no forecast of the year after it', () => {
  assert.match(html, /const canForecast = !yearIsPast\(\);/);
  assert.match(html, /\[data-mode="forecast"\]'\)\.forEach\(b => b\.classList\.toggle\('hidden', !canForecast\)\)/);
  assert.match(html, /if \(!canForecast && trendMode === 'forecast'\)\{\s*\n\s*trendMode = 'total';/);
});

test('the year selector is a reader\'s control, not an editor one', () => {
  // Finance and leadership are exactly the people who will not have edit
  // rights, so it must sit outside the admin-only toolbar.
  const m = html.match(/<select id="yearSel"[^>]*>/);
  assert.ok(m, 'the selector exists');
  assert.ok(!/admin-only/.test(m[0]), 'and is not gated on edit rights');
  const sel = html.indexOf('<select id="yearSel"');
  const bar = html.indexOf('<div class="toolbar admin-only"');
  assert.ok(sel > -1 && bar > sel, 'it sits before the admin-only toolbar, outside it');
});
