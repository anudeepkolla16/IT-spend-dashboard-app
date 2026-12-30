// Run with: node --test
//
// Money is written to the cent wherever a full amount is shown.
//
// The sheet holds cents — AWS at 2,260.67, Adobe at 37.16, Filestack at 73.31
// — and the Activity log and the sync report have always quoted them. The
// display formatters rounded, so the same charge read $2,401.67 on one page
// and $2,402 on another, and a month cell of 2,260.67 showed as "2.3K", which
// is exactly the figure someone is checking against the sheet.
//
// A chart's axis is the one thing that stays abbreviated: it is a scale, not
// a value, and $2,260.67 down the side of a plot is unreadable.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function fmts() {
  const a = html.indexOf('const fmtUSD =');
  const b = html.indexOf('function monthLabel(', a);
  assert.ok(a > -1 && b > a, 'the formatters must sit where the test expects');
  return new Function(`${html.slice(a, b)}; return { fmtUSD, fmtShort, fmtCell };`)();
}

test('a full amount always carries its cents', () => {
  const { fmtUSD } = fmts();
  assert.strictEqual(fmtUSD(2260.67), '$2,260.67');
  assert.strictEqual(fmtUSD(37.16), '$37.16');
  assert.strictEqual(fmtUSD(425), '$425.00', 'a round figure says so rather than hiding it');
  assert.strictEqual(fmtUSD(757387.5), '$757,387.50');
  assert.strictEqual(fmtUSD(0), '$0.00');
  assert.strictEqual(fmtUSD(null), '$0.00');
  assert.strictEqual(fmtUSD(-1486.3), '-$1,486.30');
});

test('a month cell is written out, not abbreviated', () => {
  const { fmtCell } = fmts();
  assert.strictEqual(fmtCell(2260.67), '2,260.67');
  assert.strictEqual(fmtCell(40271.52), '40,271.52');
  assert.strictEqual(fmtCell(73.31), '73.31');
  assert.strictEqual(fmtCell(425), '425.00');
});

test('an empty cell stays empty: nothing charged is not zero charged', () => {
  const { fmtCell } = fmts();
  assert.strictEqual(fmtCell(0), '');
  assert.strictEqual(fmtCell(null), '');
  assert.strictEqual(fmtCell(undefined), '');
});

test('a chart axis stays a scale', () => {
  const { fmtShort } = fmts();
  assert.strictEqual(fmtShort(70463), '$70.5K');
  assert.strictEqual(fmtShort(1.2e6), '$1.20M');
  // And it is only ever used for one: every other figure goes through fmtUSD.
  const uses = [...html.matchAll(/fmtShort\(/g)].length;
  const onAxes = [...html.matchAll(/callback:\s*v\s*=>\s*fmtShort\(v\)/g)].length;
  assert.strictEqual(uses, onAxes, 'fmtShort is for axis ticks and nothing else');
});

test('the breakdown footer is written like the cells it totals', () => {
  // An abbreviated total under written-out cells cannot be checked against
  // them, which is the whole point of having the row.
  assert.match(html, /foot\.countByMonth\[m\] \? fmtUSD\(foot\.byMonth\[m\]\) : '—'/);
  assert.match(html, /\$\{fmtUSD\(foot\.grand\)\}<\/td><\/tr>/);
});

test('the page and the sheet-writing side now agree', () => {
  // amtFmt and the sync report already wrote cents; fmtUSD is what did not.
  assert.match(html, /const amtFmt = n => .*minimumFractionDigits:2,maximumFractionDigits:2/);
  assert.match(html, /minimumFractionDigits:2,maximumFractionDigits:2\}\);\n/, 'fmtUSD writes cents');
  assert.match(html, /\(Number\(n\|\|0\) < 0 \? '-\$' : '\$'\)/, 'and puts the sign before the currency');
});
