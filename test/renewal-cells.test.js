// Run with: node --test
//
// Four apps never appeared on the Renewals tab at all, and nothing on the
// page said one was missing. Their renewal cells are what someone actually
// typed:
//
//   RB2B           "29 th of every month "   a space inside the suffix
//   Extrovert      "10h of every month"      a t missing from "10th"
//   MetalPriceAPI  "28th every month"        "of" missing
//   ZOHO Books     "01-03-2027,01-08-2027"   two dates, billed twice a year
//
// The first three are the ordinal written loosely. The fourth is a cell that
// holds more than one renewal, which the page had no way to express.
//
// Silence was the worse half of the bug: a date nobody can read now says so
// on the page, so the next typo is visible instead of absent.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function parsers() {
  const a = html.indexOf('const MONTH_IDX');
  const b = html.indexOf('function renderRenewals(');
  assert.ok(a > -1 && b > a, 'the renewal parsers must sit where the test expects');
  return new Function(`${html.slice(a, b)}; return { parseRenewal, parseRenewals };`)();
}

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

test('the four cells the sheet actually holds now read', () => {
  const { parseRenewals } = parsers();
  const day = (text) => {
    const r = parseRenewals(text);
    assert.strictEqual(r.length, 1, `one renewal from ${JSON.stringify(text)}`);
    assert.ok(r[0].recurring, 'and it recurs');
    return r[0].date.getDate();
  };
  assert.strictEqual(day('29 th of every month '), 29, 'RB2B');
  assert.strictEqual(day('10h of every month'), 10, 'Extrovert');
  assert.strictEqual(day('28th every month'), 28, 'MetalPriceAPI');
});

test('a cell holding two dates gives two renewals', () => {
  const { parseRenewals } = parsers();
  const r = parseRenewals('01-03-2027,01-08-2027');   // ZOHO Books, billed twice a year
  assert.strictEqual(r.length, 2);
  assert.deepStrictEqual(r.map(x => iso(x.date)), ['2027-03-01', '2027-08-01'],
    'day-month-year, six months apart — which is what twice-yearly looks like');
  assert.ok(r.every(x => !x.recurring));
});

test('a date with a comma in it is still one date, not two halves', () => {
  // "Sep 19, 2026" would split into "Sep 19" and "2026". The whole cell is
  // tried first for exactly this reason.
  const { parseRenewals } = parsers();
  const r = parseRenewals('Sep 19, 2026');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(iso(r[0].date), '2026-09-19');
});

test('a cell is read whole or not at all', () => {
  const { parseRenewals } = parsers();
  // One half readable is not half a renewal — it is a cell to report.
  assert.deepStrictEqual(parseRenewals('01-03-2027, sometime in August'), []);
  assert.deepStrictEqual(parseRenewals('whenever'), []);
  assert.deepStrictEqual(parseRenewals(''), []);
  assert.deepStrictEqual(parseRenewals(null), []);
});

test('every form the sheet already used still reads the same', () => {
  const { parseRenewals } = parsers();
  const same = {
    '15th of every month': 15, '30th of every month': 30, '1st of every month': 1,
    '3rd of every month': 3, '2nd of every month': 2, '9th of every month': 9,
    '12th of every month': 12, '28th of every month': 28, '7th of every month': 7,
    'monthly on the 5th': 5, 'every month on the 14th': 14,
  };
  for (const [text, day] of Object.entries(same)) {
    const r = parseRenewals(text);
    assert.strictEqual(r.length, 1, text);
    assert.strictEqual(r[0].date.getDate(), day, text);
    assert.ok(r[0].recurring, text);
  }
  const dated = { 'Sep 19, 2026': '2026-09-19', '1/21/2027': '2027-01-21',
                  '9/15/2027': '2027-09-15', '19 Sep 2026': '2026-09-19',
                  '2026-09-19': '2026-09-19' };
  for (const [text, want] of Object.entries(dated)) {
    const r = parseRenewals(text);
    assert.strictEqual(r.length, 1, text);
    assert.strictEqual(iso(r[0].date), want, text);
    assert.ok(!r[0].recurring, text);
  }
});

test('a cancelled or empty cell is not a renewal and not a complaint', () => {
  const { parseRenewals } = parsers();
  for (const t of ['cancled after Oct', 'Cancled after Sep', 'cancled after june', '', '   ']) {
    assert.deepStrictEqual(parseRenewals(t), [], t);
  }
  // Neither reaches the warning: blank is "not recorded yet", cancelled is over.
  assert.match(html, /if \(t && !isCancelled\(t\)\) unreadable\.push\(\{ name: a\.name, text: t \}\);/);
});

test('a date that cannot be read is reported, not dropped in silence', () => {
  assert.match(html, /window\.RENEWAL_UNREADABLE = unreadable;/);
  assert.match(html, /const bad = window\.RENEWAL_UNREADABLE \|\| \[\];/);
  assert.match(html, /note\.classList\.toggle\('hidden', !bad\.length\);/);
  assert.match(html, /renewal date\$\{bad\.length===1\?'':'s'\} in the sheet could not be read/);
  assert.match(html, /<div class="unread-note hidden" id="renewalsUnread"><\/div>/);
  // The cell's own text is shown so it can be found and fixed, and it is the
  // sheet's text, so it is escaped before it reaches the page.
  assert.match(html, /replace\(\/\[&<>\]\/g, c => \(\{'&':'&amp;','<':'&lt;','>':'&gt;'\}\[c\]\)\)/);
});

test('the warning is drawn on both tabs, above whichever list is showing', () => {
  // An app whose date cannot be read is missing from the monthly list and the
  // yearly one alike, so the note cannot live inside either.
  const note = html.indexOf('const note = $(\'#renewalsUnread\');');
  const list = html.indexOf("const el = $('#renewalsList');");
  const empty = html.indexOf('if (!items.length){', list);
  assert.ok(note > -1 && list > note, 'the note is set before the list is chosen');
  assert.ok(empty > list, 'and before the early return for an empty list');
});
