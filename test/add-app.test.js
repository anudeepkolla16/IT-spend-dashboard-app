// Run with: node --test
//
// "can we also add option to add new apps from dashboard itself"
//
// Adding a row to the spend sheet by hand means putting it in the right place,
// filling six columns found by their header text, remembering that the
// Invoices tracker is a second sheet needing the same row, and knowing that a
// row below the Total row's SUM range is a row the month totals leave out.
//
// The name is the one thing nothing can change afterwards: the archive's
// folders, the filing rules, the locks and the audit log all join on it. So a
// clash is caught before anything is written, and the check ignores case and
// spacing — "Product Fruits" and "product  fruits" would be two rows for one
// app and nothing downstream could tell them apart.

const test = require('node:test');
const assert = require('node:assert');

const { planAdd, findTotalRow, COLUMNS } = require('../lib/amounts/add-app');
const excel = require('../lib/excel');

// A sheet shaped like the real one: header row, four apps, a Total row, and
// the columns in an order nothing may depend on.
const HEADERS = ['APPLICATION / SW / LICENSE', 'Department', 'POC', 'Recurring/Onetime',
                 'Frequency', 'Renewal', 'Payment Method', 'Jan-26', 'Feb-26'];
const VALUES = [
  ['The IT spend sheet', '', '', '', '', '', '', '', ''],
  HEADERS,
  ['Adobe', 'Design', 'Bhavana', 'Recurring', 'Monthly', '12/04/2026', 'US Debit Card', 37.16, 37.16],
  ['AWS', 'DE', 'Ashyam', 'Recurring', 'Monthly', '', 'US Debit Card', 2260.67, 2374.66],
  ['Product Fruits', 'Product', 'Abhishek', 'Recurring', 'Monthly', '', 'US Debit Card', 159, 159],
  ['Total', '', '', '', '', '', '', 2456.83, 2570.82],
];
const USED = { values: VALUES, text: VALUES, formulas: VALUES, start: { row: 0, col: 0 } };
const grid = () => excel.locateGrid(VALUES, VALUES);

test('the Total row is found, and the new row goes directly above it', () => {
  const total = findTotalRow(grid(), USED);
  assert.strictEqual(total.row, 6, 'Total is the sixth row of the sheet');

  const p = planAdd(grid(), USED, { name: 'Linear' });
  assert.strictEqual(p.at, 6, 'the new row takes the Total row\'s number and pushes it down');
  assert.strictEqual(p.totalRowWas, 6);
});

test('every column the sheet has is written, found by its header not its position', () => {
  const p = planAdd(grid(), USED, {
    name: 'Linear', dept: 'Product', poc: 'Pranav', recurring: 'Recurring',
    cycle: 'Monthly', renewalDate: '9th of every month', paymentMethod: 'US Debit Card',
  });
  const by = Object.fromEntries(p.cells.map(c => [c.key, c]));
  assert.strictEqual(by.name.address, 'A6');
  assert.strictEqual(by.dept.address, 'B6');
  assert.strictEqual(by.poc.address, 'C6');
  assert.strictEqual(by.recurring.address, 'D6', 'Recurring/Onetime sits before Frequency here');
  assert.strictEqual(by.cycle.address, 'E6');
  assert.strictEqual(by.renewalDate.address, 'F6');
  assert.strictEqual(by.paymentMethod.address, 'G6');
  assert.strictEqual(by.renewalDate.value, '9th of every month');
});

test('a month cell is never written: the figures come from the invoices', () => {
  const p = planAdd(grid(), USED, { name: 'Linear', dept: 'Product' });
  const monthCols = new Set(['H', 'I']);
  for (const c of p.cells) assert.ok(!monthCols.has(c.address[0]), `${c.address} is a month column`);
});

test('a field left blank leaves its cell blank rather than writing an empty string', () => {
  const p = planAdd(grid(), USED, { name: 'Linear' });
  assert.deepStrictEqual(p.cells.map(c => c.key), ['name'], 'only the name was given');
});

// --- the name, which nothing downstream can change -------------------------

test('a name already in the sheet is refused, whatever its spacing or case', () => {
  for (const name of ['Product Fruits', 'product fruits', 'PRODUCT  FRUITS', ' product-fruits ']) {
    assert.throws(() => planAdd(grid(), USED, { name }), /already has a row/,
      `"${name}" is the row the sheet already holds`);
  }
});

test('an empty name is refused before anything is written', () => {
  for (const name of ['', '   ', undefined, null]) {
    assert.throws(() => planAdd(grid(), USED, { name }), /name is required/);
  }
});

test('"Total" is the sheet\'s own summary row, not an app', () => {
  // A row called Total would be read as the summary by locateGrid and by every
  // reader after it.
  assert.throws(() => planAdd(grid(), USED, { name: 'total' }), /summary row/);
  assert.throws(() => planAdd(grid(), USED, { name: 'Total' }), /summary row/);
});

test('a value too long for its column is refused, not truncated', () => {
  assert.throws(() => planAdd(grid(), USED, { name: 'x'.repeat(121) }), /too long/);
  assert.throws(() => planAdd(grid(), USED, { name: 'Linear', dept: 'y'.repeat(61) }), /Department is longer/);
});

test('a sheet with no Total row says so rather than guessing where to put the row', () => {
  const noTotal = VALUES.slice(0, -1);
  assert.throws(
    () => planAdd(excel.locateGrid(noTotal, noTotal), { ...USED, values: noTotal }, { name: 'Linear' }),
    /Total row/);
});

test('a column this sheet does not have is reported, never invented', () => {
  // Not every workbook carries every column. A value with nowhere to go is
  // listed back rather than written into whichever cell happened to be free.
  const narrow = [
    ['APPLICATION / SW / LICENSE', 'Department', 'Jan-26'],
    ['Adobe', 'Design', 37.16],
    ['Total', '', 37.16],
  ];
  const p = planAdd(excel.locateGrid(narrow, narrow), { values: narrow, text: narrow, start: { row: 0, col: 0 } },
    { name: 'Linear', dept: 'Product', poc: 'Pranav', paymentMethod: 'US Debit Card' });
  assert.deepStrictEqual(p.cells.map(c => c.key), ['name', 'dept']);
  assert.deepStrictEqual(p.skipped.map(s => s.label).sort(), ['POC', 'Payment method']);
});

test('a sheet with no name column cannot take a row at all', () => {
  const headless = [['Department', 'Jan-26'], ['Design', 1]];
  assert.throws(() => excel.locateGrid(headless, headless), /header row/);
});

// --- what the row has to be worth having -----------------------------------

test('the columns offered are the ones the sheet itself carries', () => {
  // The form and the writer read from one list; a column added to one and not
  // the other is a field the page collects and nothing writes.
  const fromSheet = require('fs').readFileSync(require('path').join(__dirname, '..', 'api', 'spend-data.js'), 'utf8');
  for (const c of COLUMNS) {
    if (c.key === 'name') continue;
    // The pattern's own source, not the pattern applied to the source: these
    // are the header regexes, and spend-data carries the same ones verbatim.
    assert.ok(fromSheet.includes(c.match.source),
      `spend-data must read the ${c.label} column this writes (/${c.match.source}/)`);
  }
});

test('the row is added inside the Total row\'s range, and the sums are rewritten anyway', () => {
  // Excel usually widens a SUM when a row is inserted inside its range, and
  // "usually" is not something to write a month total on. The handler reruns
  // the same repair Check Totals performs, from the sheet as it then stands.
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'amounts', 'add-app.js'), 'utf8');
  assert.match(src, /const fixTotals = require\('\.\/fix-totals'\);/, 'reused, not restated');
  assert.match(src, /fixTotals\.plan\(after\.grid/, 'and run against the grid AFTER the insert');
  assert.ok(src.indexOf('excel.insertRow') < src.indexOf('fixTotals.plan'), 'the repair comes after the insert');
});

test('the insert moves the whole row, not a few columns', () => {
  // Shifting a range of cells down would leave the rest of the sheet on the
  // old rows. "6:6" is Excel's notation for an entire row.
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'excel.js'), 'utf8');
  assert.match(src, /range\(address='\$\{n\}:\$\{n\}'\)\/insert/);
  assert.match(src, /shift: 'Down'/);
});

test('the tracker gets the same row, and a failure there does not undo the app', () => {
  // The tracker is matched by app name and will not invent a row, so without
  // one the new app can never be ticked. But the sheet that matters already
  // has the app by then, so the tracker is attempted after the session closes
  // and its failure is reported rather than thrown.
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'amounts', 'add-app.js'), 'utf8');
  assert.match(src, /tracker = await addTrackerRow\(token, ctx, planned\.name\);/);
  assert.match(src, /catch \(e\) \{\s*\n\s*tracker = \{ added: false, why: e\.message \};/);
});

test('the write is read back rather than assumed', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'amounts', 'add-app.js'), 'utf8');
  assert.match(src, /const landed = \(after\.grid\.apps \|\| \[\]\)\.some/);
});

test('it is an editor-only action, and it is logged', () => {
  const route = require('fs').readFileSync(require('path').join(__dirname, '..', 'api', 'amounts.js'), 'utf8');
  assert.match(route, /'add-app': addApp/, 'it hangs off the gated route');
  assert.ok(route.indexOf('requireEditor(req, res)') < route.indexOf('const handler = ROUTES[action]'));
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', 'amounts', 'add-app.js'), 'utf8');
  assert.match(src, /await appendLog\(/, 'the audit trail');
  assert.match(src, /recordActivity\(token, ctx\.driveId, 'add-app'/, 'and the Activity feed');
});
