// Run with: node --test
//
// The Renewals tab follows the year selector too. The sheet holds one date
// per app — the NEXT renewal — so a year view cannot be a history of what
// renewed. What it can be, and what it is, is every dated renewal that falls
// inside the chosen year.
//
// Two things that read differently once a year is chosen:
//
//   The horizon stops being "the next six months from today" and becomes the
//   year itself, so a renewal earlier in the year is included rather than
//   filtered out for being in the past.
//
//   A monthly renewal recurs, so it has no year of its own. It is listed
//   under the view's own month — December of a year that has finished —
//   rather than dating a page headed 2026 into 2027.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// drawRenewalsTab's choice of rows, lifted with the page stubbed out.
function tab(mode, viewYear, today) {
  const a = html.indexOf('function drawRenewalsTab(){');
  const b = html.indexOf("  // A countdown to a date", a);
  assert.ok(a > -1 && b > a, 'the row choice must sit where the test expects');
  return (items) => new Function('ITEMS', `
    const window = { RENEWAL_ITEMS: ITEMS };
    const renewalsTab = ${JSON.stringify(mode)};
    const VIEW_YEAR = ${JSON.stringify(viewYear || '')};
    const RENEWAL_HORIZON_DAYS = 183;
    ${html.slice(a, b).replace('function drawRenewalsTab(){', '')}
    return items;`)(items);
}

const TODAY = new Date('2027-03-20T00:00:00');
const at = (iso, name, recurring) => {
  const date = new Date(iso + 'T00:00:00');
  return { name, recurring: !!recurring, date, dept: 'IT', cost: 10,
           days: Math.round((date - TODAY) / 86400000) };
};

const ITEMS = [
  at('2026-02-10', 'Early 2026'),
  at('2026-11-30', 'Late 2026'),
  at('2027-04-15', 'Soon 2027'),
  at('2027-12-20', 'Late 2027'),
  at('2028-06-01', 'Far off'),
  at('2027-03-05', 'Monthly one', true),
];

test('with no year chosen the horizon is the next six months, as before', () => {
  const rows = tab('yearly', '')(ITEMS).map(x => x.name);
  assert.deepStrictEqual(rows, ['Soon 2027']);
  // Late 2027 is 275 days out, past the 183-day horizon; 2026 is behind us.
});

test('choosing a year makes that year the horizon, past dates included', () => {
  const rows = tab('yearly', '2026')(ITEMS).map(x => x.name);
  assert.deepStrictEqual(rows, ['Early 2026', 'Late 2026'],
    'both 2026 dates, in date order, although both have already happened');
});

test('a year still running shows the whole year, not six months of it', () => {
  const rows = tab('yearly', '2027')(ITEMS).map(x => x.name);
  assert.deepStrictEqual(rows, ['Soon 2027', 'Late 2027'],
    'December is 275 days out and would have been cut by the six-month horizon');
});

test('a year with no dated renewal in it comes back empty, not full', () => {
  assert.deepStrictEqual(tab('yearly', '2029')(ITEMS), []);
  assert.match(html, /No dated renewal in the sheet falls in \$\{VIEW_YEAR\}\./);
});

test('the monthly tab is the recurring ones, whatever year is chosen', () => {
  for (const y of ['', '2026', '2027']) {
    assert.deepStrictEqual(tab('monthly', y)(ITEMS).map(x => x.name), ['Monthly one'],
      `monthly tab under ${y || 'all years'}`);
  }
});

test('a monthly renewal is listed under the view\'s month, not the real one', () => {
  // Otherwise a 2026 view opened in 2027 schedules its monthly renewals into
  // 2027 and dates every row outside the year the page is headed with.
  assert.match(html, /const \[vy, vm\] = viewMonthKey\(0\)\.split\('-'\)\.map\(Number\);/);
  assert.match(html, /const monthEnd = new Date\(vy, vm, 0\);/);
  assert.match(html, /const date = new Date\(vy, vm - 1, day\);/);
  assert.ok(!/new Date\(today\.getFullYear\(\), today\.getMonth\(\), day\)/.test(html),
    'the real month no longer decides it');
  // And the heading names that month.
  assert.match(html, /const \[ay, am\] = viewMonthKey\(0\)\.split\('-'\)\.map\(Number\);/);
  assert.match(html, /new Date\(ay, am - 1, 1\)\.toLocaleDateString\('en-US',\{month:'long',year:'numeric'\}\)/);
});

test('a finished year drops the countdown, and the heading says the year', () => {
  assert.match(html, /const countdown = !yearIsPast\(\);/);
  assert.match(html, /const past = countdown && x\.days < 0;/);
  assert.match(html, /\$\{countdown \? `<span class="pill \$\{urgency\}">\$\{label\}<\/span>` : ''\}/);
  assert.match(html, /renewal\$\{items\.length===1\?'':'s'\} dated in \$\{VIEW_YEAR\}\$\{value\}/);
  assert.match(html, /Every renewal dated in \$\{VIEW_YEAR\}, and the monthly ones/);
});

test('the renewal cost still comes from the year being looked at', () => {
  // renderRenewals is handed build()'s already-scoped rows, so the figure
  // beside a renewal is the latest charge inside the chosen year.
  assert.match(html, /const charged = latestActualRowsPerApp\(all\.filter\(r=>r\.kind==='Apps'\)\);/);
  assert.match(html, /renderRenewals\(all\);/);
  const filt = html.indexOf('appRows.filter(x => inViewYear(x.month))');
  const call = html.indexOf('renderRenewals(all);');
  assert.ok(filt > -1 && call > filt, 'the rows are narrowed before renewals read them');
});
