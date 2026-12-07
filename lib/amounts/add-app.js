const { getGraphToken } = require('../graph');
const { verify, parseCookies } = require('../session');
const excel = require('../excel');
const { openSpendSheet, appendLog } = require('../spend-sheet');
const { recordActivity } = require('../activity');
const { norm } = require('../vendor-map');
const fixTotals = require('./fix-totals');

// Adding an app row to the sheet, from the dashboard.
//
// Until now a new app meant opening the workbook, inserting a row in the right
// place, filling six columns and remembering that the Invoices tracker is a
// second sheet that needs the same row — and that a row added below the Total
// row's SUM range is a row the month totals quietly leave out.
//
// The row goes directly ABOVE the Total row, so it is the last app and the
// sheet keeps its shape. Excel usually widens a SUM when a row is inserted
// inside its range, but "usually" is not something to write a figure on, so
// the Total row's formulas are rewritten afterwards from the grid as it then
// stands — the same repair Check Totals performs, reused rather than restated.
//
// The name is the one thing that cannot be changed afterwards: every other
// part of this app joins on it — the invoice archive's folders, the filing
// rules, the locks, the audit log. So it is checked against the rows already
// there before anything is written, and the check ignores case and spacing,
// because "Product Fruits" and "product  fruits" would be two rows for one
// app and nothing downstream would tell them apart.

// The sheet's own columns, found by their header text because the sheet's
// column order is not fixed. Only the name is required; a column this sheet
// does not have is skipped rather than invented.
const COLUMNS = [
  { key: 'name', label: 'Application', match: /application|sw\s*\/\s*license/i, max: 120, required: true },
  { key: 'dept', label: 'Department', match: /department/i, max: 60 },
  { key: 'poc', label: 'POC', match: /poc/i, max: 60 },
  { key: 'renewalDate', label: 'Renewal date', match: /renewal/i, max: 40 },
  { key: 'recurring', label: 'Recurring/Onetime', match: /recurring\s*\/\s*onetime/i, max: 20 },
  { key: 'cycle', label: 'Frequency', match: /frequency/i, max: 30 },
  { key: 'paymentMethod', label: 'Payment method', match: /payment\s*method/i, max: 60 },
];

const colOf = (headers, match) =>
  (headers || []).findIndex(h => match.test(String(h == null ? '' : h)));

// The row the Total line sits on, 1-based, and its index into the grid. The
// name cell reads "Total"; locateGrid leaves it out of grid.apps, so it has to
// be found directly.
function findTotalRow(grid, used) {
  for (let i = grid.headerRowIdx + 1; i < used.values.length; i++) {
    const name = String((used.values[i] || [])[grid.nameCol] ?? '').trim();
    if (/^total$/i.test(name)) return { rowIdx: i, row: used.start.row + i + 1 };
  }
  return null;
}

// What will be written, worked out without touching the workbook, so the page
// can show it and a test can check it. Throws on anything that would make a
// row nothing else could use.
function planAdd(grid, used, fields) {
  const name = String((fields && fields.name) || '').trim();
  if (!name) throw new Error('An application name is required.');
  if (name.length > 120) throw new Error('That name is too long for the sheet.');
  if (/^total$/i.test(name)) throw new Error('"Total" is the sheet\'s own summary row, not an app.');

  const clash = (grid.apps || []).find(a => norm(a.name) === norm(name));
  if (clash) throw new Error(`The sheet already has a row for "${clash.name}". Open it from Applications to edit it.`);

  const total = findTotalRow(grid, used);
  if (!total) throw new Error('Could not find the Total row in the sheet, so there is nowhere to put the new row.');

  // Directly above Total: the new row takes Total's number and Total moves down.
  const at = total.row;

  const cells = [];
  const skipped = [];
  for (const c of COLUMNS) {
    const value = String((fields && fields[c.key]) != null ? fields[c.key] : '').trim();
    const colIdx = colOf(grid.headers, c.match);
    if (colIdx === -1) {
      if (c.required) throw new Error(`The sheet has no "${c.label}" column.`);
      if (value) skipped.push({ label: c.label, value, why: 'the sheet has no such column' });
      continue;
    }
    if (value.length > c.max) throw new Error(`${c.label} is longer than ${c.max} characters.`);
    if (!value && !c.required) continue;          // an empty cell is left empty
    cells.push({
      key: c.key,
      label: c.label,
      value,
      address: `${excel.colLetter(used.start.col + colIdx)}${at}`,
    });
  }

  return { name, at, totalRowWas: total.row, cells, skipped };
}

const sessionOf = (req) => {
  try { return verify(parseCookies(req.headers.cookie).session) || null; } catch (_) { return null; }
};

// The Invoices tracker is a second worksheet with the same app-rows shape, and
// it is matched by app name. A row missing there is not an error — the tracker
// reports an app it does not carry rather than inventing one — but it does
// mean the new app can never be ticked, so the row is added there too. A
// failure here is reported and does not undo the spend row: the sheet that
// matters already has the app, and the tracker row can be added by hand.
async function addTrackerRow(token, ctx, name) {
  const sheets = await excel.listWorksheets(token, ctx.driveId, ctx.itemId);
  const sheetName = sheets.map(s => s.name).find(n => /tracker/i.test(n));
  if (!sheetName) return { added: false, why: 'the workbook has no Invoices tracker sheet' };

  const used = await excel.readUsedRange(token, ctx.driveId, ctx.itemId, sheetName);
  const grid = excel.locateGrid(used.values, used.text);
  if ((grid.apps || []).some(a => norm(a.name) === norm(name))) {
    return { added: false, why: 'the tracker already has that row' };
  }

  const total = findTotalRow(grid, used);
  const last = grid.apps.length ? grid.apps[grid.apps.length - 1].rowIdx : grid.headerRowIdx;
  const at = total ? total.row : used.start.row + last + 2;
  await excel.insertRow(token, ctx.driveId, ctx.itemId, sheetName, at);
  const address = `${excel.colLetter(used.start.col + grid.nameCol)}${at}`;
  await excel.writeCell(token, ctx.driveId, ctx.itemId, sheetName, address, name);
  return { added: true, sheet: sheetName, address, row: at };
}

module.exports = async (req, res) => {
  let sessionId = null, ctx = null, token = null;
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }

    const body = req.body || {};
    const apply = !!body.apply;

    token = await getGraphToken();
    const pre = await openSpendSheet(token);
    sessionId = await excel.createSession(token, pre.driveId, pre.itemId);
    ctx = await openSpendSheet(token, sessionId);
    const used = { values: ctx.values, formulas: ctx.formulas, start: ctx.start };

    const planned = planAdd(ctx.grid, used, body);

    if (!apply) {
      await excel.closeSession(token, ctx.driveId, ctx.itemId, sessionId);
      res.status(200).json({ ok: true, applied: false, sheet: ctx.sheetName, ...planned });
      return;
    }

    // 1. The row itself.
    await excel.insertRow(token, ctx.driveId, ctx.itemId, ctx.sheetName, planned.at, sessionId);
    for (const c of planned.cells) {
      await excel.writeCell(token, ctx.driveId, ctx.itemId, ctx.sheetName, c.address, c.value, sessionId);
    }

    // 2. The month totals, from the sheet as it now stands. Whether or not
    //    Excel widened its own SUMs, this makes them right.
    const after = await openSpendSheet(token, sessionId);
    const totals = fixTotals.plan(after.grid, { values: after.values, formulas: after.formulas, start: after.start });
    const repaired = [];
    for (const c of totals.changes.filter(x => x.needsFix)) {
      try {
        await excel.writeFormula(token, ctx.driveId, ctx.itemId, ctx.sheetName, c.address, c.to, sessionId);
        repaired.push(c.month);
      } catch (e) {
        c.error = e.message;
      }
    }

    // 3. Did it land? The row is read back rather than assumed: an insert that
    //    silently went elsewhere would leave a sheet nobody had checked.
    const landed = (after.grid.apps || []).some(a => norm(a.name) === norm(planned.name));

    await excel.closeSession(token, ctx.driveId, ctx.itemId, sessionId);
    sessionId = null;

    let tracker = { added: false, why: 'not attempted' };
    try {
      tracker = await addTrackerRow(token, ctx, planned.name);
    } catch (e) {
      tracker = { added: false, why: e.message };
    }

    const session = sessionOf(req);
    const by = (session && (session.email || session.name)) || 'unknown';

    await appendLog(token, ctx.driveId, {
      at: new Date().toISOString(), by, source: 'add-app', attribution: 'dashboard-edit', sheet: ctx.sheetName,
      cells: planned.cells.map(c => ({ app: planned.name, month: null, field: c.key, address: c.address, before: null, after: c.value })),
      failed: totals.changes.filter(c => c.error).map(c => ({ month: c.month, error: c.error })),
    });
    await recordActivity(token, ctx.driveId, 'add-app', by,
      `Added ${planned.name} to the sheet`,
      `row ${planned.at}${tracker.added ? ' · tracker row added' : ''}`);

    res.status(200).json({
      ok: true, applied: true, by, sheet: ctx.sheetName,
      name: planned.name, row: planned.at, landed,
      wrote: planned.cells.map(c => ({ label: c.label, value: c.value, address: c.address })),
      skipped: planned.skipped,
      totalsRepaired: repaired,
      totalsFailed: totals.changes.filter(c => c.error).map(c => ({ month: c.month, error: c.error })),
      tracker,
    });
  } catch (err) {
    if (sessionId && ctx && token) {
      try { await excel.closeSession(token, ctx.driveId, ctx.itemId, sessionId); } catch (_) {}
    }
    res.status(400).json({ error: (err && err.message) || String(err) });
  }
};

module.exports.planAdd = planAdd;
module.exports.COLUMNS = COLUMNS;
module.exports.findTotalRow = findTotalRow;
