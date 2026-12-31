const XLSX = require('xlsx');
const { getGraphToken, resolveDriveId, encodeGraphPath, graphFetch } = require('../lib/graph');
const { pickSpendSheet } = require('../lib/excel');

// Which build is answering. index.html is one static file with no build
// step, so it cannot carry its own version; the API reports it instead and
// the page compares. A deployment-specific Vercel hostname stays live for
// ever and pins one build, and a tab left open keeps the build it loaded
// with — both look exactly like the current page, which is how a shipped
// change was once reported as missing.
const BUILD = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || 'dev';

const MONTH_RE = /^([A-Za-z]{3})-(\d{2})$/;
const MONTH_MAP = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };

function normMonthHeader(h) {
  const m = String(h || '').trim().match(MONTH_RE);
  if (!m) return null;
  const mon = MONTH_MAP[m[1].toLowerCase()];
  if (!mon) return null;
  return `20${m[2]}-${String(mon).padStart(2, '0')}`;
}

function cycleFromRow(recurringOnetime, frequency) {
  const ro = String(recurringOnetime || '').toLowerCase();
  const f = String(frequency || '').toLowerCase();
  if (ro.includes('one')) return 'One-time';
  const numMatch = f.match(/(\d+)\s*year/);
  if (numMatch) return `${numMatch[1]} Years`;
  // "Half Yearly" contains "year", so it has to be tested before the year rule —
  // otherwise Keka's half-yearly billing is reported as Annual and its cost gets
  // spread over twelve months instead of six.
  if (f.includes('half')) return 'Half-Yearly';
  if (f.includes('year') || f.includes('annual')) return 'Annual';
  if (f.includes('quarter')) return 'Quarterly';
  if (f.includes('week')) return 'Weekly';
  return 'Monthly';
}

function inferCurrency() {
  // Confirmed with the sheet owner: every amount in this workbook is in USD,
  // regardless of which card/bank (US or Indian) was used to pay it.
  return 'USD';
}

async function downloadWorkbook(token) {
  const upn = (process.env.TARGET_USER_UPN || '').trim();
  const filePath = (process.env.TARGET_FILE_PATH || 'Anudeep Excel sheets/Saras Apps & Subscriptions Purchase from Jan 26 .xlsx').trim();
  if (!upn) throw new Error('Missing TARGET_USER_UPN env var');

  const driveId = await resolveDriveId(token, upn);
  const url = `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(driveId)}/root:/${encodeGraphPath(filePath)}:/content`;
  const res = await graphFetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Graph file download failed (${res.status}) for path "${filePath}": ${text.slice(0, 300)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

// The workbook's sheets as pickSpendSheet wants them: a name and whether the
// owner has hidden it. xlsx reports that in Workbook.Sheets, by position,
// where Hidden is 1 (hidden) or 2 (very hidden).
function sheetsOf(wb) {
  const meta = (wb.Workbook && wb.Workbook.Sheets) || [];
  return wb.SheetNames.map((name, i) => ({
    name,
    visibility: (meta[i] && meta[i].Hidden) ? 'Hidden' : 'Visible',
  }));
}

function parseWorkbook(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  // Not SheetNames[0]. The workbook gained a hidden, empty "Spendings 2027"
  // as the first sheet, and the dashboard read it: every figure came back
  // empty, every chart blank, and nothing said which sheet it had read.
  const sheetName = pickSpendSheet(sheetsOf(wb));
  const sheet = wb.Sheets[sheetName];
  // raw:false renders cells using their Excel number format (so date-formatted
  // headers like "Jan-26" come through as that display text, not a serial number).
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });

  let headerRowIdx = -1;
  let headers = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const hasMonthCol = row.some(c => normMonthHeader(c));
    const hasNameCol = row.some(c => /application|sw\s*\/\s*license/i.test(String(c)));
    if (hasMonthCol && hasNameCol) { headerRowIdx = i; headers = row; break; }
  }
  if (headerRowIdx === -1) {
    const sample = rows.slice(0, 15).map((r, i) => `${i}: ${JSON.stringify(r.slice(0, 10))}`).join('\n');
    throw new Error(`Could not locate header row in the sheet. First rows seen:\n${sample}`);
  }

  const colIdx = (patterns) => headers.findIndex(h => patterns.some(p => p.test(String(h))));
  const nameCol = colIdx([/application|sw\s*\/\s*license/i]);
  const deptCol = colIdx([/department/i]);
  const pocCol = colIdx([/poc/i]);
  const renewalCol = colIdx([/renewal/i]);
  const roCol = colIdx([/recurring\s*\/\s*onetime/i]);
  const freqCol = colIdx([/frequency/i]);
  const payCol = colIdx([/payment\s*method/i]);
  const monthCols = headers.map((h, idx) => ({ idx, month: normMonthHeader(h) })).filter(x => x.month);

  const records = [];
  const apps = [];
  // Every app row's own details, whether or not it has money in it. A record is
  // produced per month with a figure, so an app set up but never charged — seven
  // of them, Zapier and Posthog among others — produced none and vanished from a
  // table that is meant to list the sheet's apps. Their identity comes from here
  // instead, and their months stay empty because that is what the sheet says.
  const appRows = [];
  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    const name = String(row[nameCol] || '').trim();
    if (!name || /^total$/i.test(name)) continue;

    const dept = String(row[deptCol] || '').trim() || 'Unassigned';
    const poc = String(row[pocCol] || '').trim();
    const renewalDate = String(row[renewalCol] || '').trim();
    const recurringOnetime = String(row[roCol] || '').trim();
    const frequency = String(row[freqCol] || '').trim();
    const paymentMethod = String(row[payCol] || '').trim();
    const cycle = cycleFromRow(recurringOnetime, frequency);
    const cur = inferCurrency(paymentMethod);
    // This sheet tracks laptop procurement as a line item alongside app subscriptions
    // (e.g. row ~41, "Laptops Procurement") rather than in a separate source.
    const kind = /laptop/i.test(name) ? 'Laptops' : 'Apps';

    // Every app row the sheet carries, whether or not it has any amounts in it.
    // A record is only produced for a month with money in it, so a row that has
    // been added but not yet charged produces none at all — and the invoice
    // checklist, which joins on the rows it can see, reported such a row as "not
    // in sheet" while the sheet was plainly holding it.
    if (!apps.includes(name)) apps.push(name);
    if (!appRows.some(a => a.name === name)) {
      appRows.push({ name, dept, poc, renewalDate, cycle, cur, paymentMethod, kind });
    }

    for (const { idx, month } of monthCols) {
      const raw = row[idx];
      const amt = typeof raw === 'number' ? raw : parseFloat(String(raw).replace(/[^0-9.\-]/g, ''));
      if (!amt || Number.isNaN(amt)) continue;
      records.push({ name, dept, poc, renewalDate, cycle, cur, month, amt, paymentMethod, kind });
    }
  }
  return { records, apps, appRows, sheet: sheetName };
}

// The workbook's "Invoices mail id" sheet: per app, which mailbox its invoices
// land in and the login the mailbox owner uses to fetch them. The dashboard's
// Password page shows it. Columns are found by header text, so the sheet can
// be reordered or gain columns without breaking the page; a column that is not
// there simply comes back empty.
const LOGIN_COLUMNS = [
  ['app', /application|sw\s*\/\s*license/i],
  ['dept', /department/i],
  ['poc', /^\s*poc/i],
  ['invoiceMail', /invoice\s*mail/i],
  ['status', /status/i],
  ['loginMail', /login\s*(mail|email|id)/i],
  ['password', /password/i],
];

function pickLoginSheet(sheetNames) {
  const preferred = (process.env.LOGIN_SHEET_NAME || 'Invoices mail id').trim().toLowerCase();
  const exact = sheetNames.find(n => n.trim().toLowerCase() === preferred);
  if (exact) return exact;
  return sheetNames.find(n => /mail\s*id|login|password/i.test(n)) || null;
}

function parseLoginSheet(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = pickLoginSheet(wb.SheetNames);
  if (!sheetName) {
    throw new Error(`The workbook has no "Invoices mail id" sheet (sheets: ${wb.SheetNames.join(', ')}). Set LOGIN_SHEET_NAME if it is called something else.`);
  }
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '', raw: false });
  const headerRowIdx = rows.findIndex(r => r.some(c => LOGIN_COLUMNS[0][1].test(String(c))));
  if (headerRowIdx === -1) throw new Error(`Could not find the header row (an "APPLICATION / SW / LICENSE" column) in the "${sheetName}" sheet.`);
  const headers = rows[headerRowIdx].map(h => String(h || '').trim());
  const cols = {};
  for (const [key, re] of LOGIN_COLUMNS) cols[key] = headers.findIndex(h => re.test(h));
  const out = [];
  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    const cell = key => (cols[key] === -1 ? '' : String(row[cols[key]] ?? '').trim());
    const app = cell('app');
    if (!app || /^total$/i.test(app)) continue;
    out.push({
      app, dept: cell('dept'), poc: cell('poc'), invoiceMail: cell('invoiceMail'),
      status: cell('status'), loginMail: cell('loginMail'), password: cell('password'),
    });
  }
  return { sheet: sheetName, columns: LOGIN_COLUMNS.filter(([k]) => cols[k] !== -1).map(([k]) => k), rows: out };
}

// Best-effort in-memory cache. Serverless instances are ephemeral (cold starts
// bypass it entirely), but it cuts down redundant Graph calls from the 5-min
// auto-poll and from multiple people viewing the dashboard within the same window.
const CACHE_TTL_MS = 60 * 1000;
let cache = { data: null, expiresAt: 0 };
// The login sheet is cached on its own: it is only fetched when someone opens
// the Password page, and the credentials it carries are kept out of the spend
// payload the dashboard polls every few minutes.
let loginCache = { data: null, expiresAt: 0 };

module.exports = async (req, res) => {
  try {
    const forceRefresh = req.query && (req.query.refresh === '1' || req.query.refresh === 'true');
    const now = Date.now();
    if (req.query && req.query.sheet === 'logins') {
      res.setHeader('Cache-Control', 'no-store');
      if (!forceRefresh && loginCache.data && now < loginCache.expiresAt) {
        res.setHeader('X-Cache', 'HIT');
        res.status(200).json(loginCache.data);
        return;
      }
      const token = await getGraphToken();
      const buffer = await downloadWorkbook(token);
      const { sheet, columns, rows } = parseLoginSheet(buffer);
      const payload = { syncedAt: new Date().toISOString(), source: 'sharepoint', build: BUILD, sheet, columns, rowCount: rows.length, rows };
      loginCache = { data: payload, expiresAt: now + CACHE_TTL_MS };
      res.setHeader('X-Cache', 'MISS');
      res.status(200).json(payload);
      return;
    }
    if (!forceRefresh && cache.data && now < cache.expiresAt) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Cache', 'HIT');
      res.status(200).json(cache.data);
      return;
    }
    const token = await getGraphToken();
    const buffer = await downloadWorkbook(token);
    const { records: rows, apps, appRows, sheet } = parseWorkbook(buffer);
    // `sheet` so the page can say which worksheet these figures came from. A
    // workbook with more than one Spendings sheet picked the wrong one once,
    // and the dashboard had no way to show that it had.
    const payload = { syncedAt: new Date().toISOString(), source: 'sharepoint', build: BUILD, sheet, rowCount: rows.length, rows, apps, appRows };
    cache = { data: payload, expiresAt: now + CACHE_TTL_MS };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Cache', 'MISS');
    res.status(200).json(payload);
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: err.message || String(err) });
  }
};

module.exports.parseLoginSheet = parseLoginSheet;
module.exports.pickLoginSheet = pickLoginSheet;
