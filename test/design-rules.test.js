// Run with: node --test
//
// Saras decided on 16 Dec 2026 that every internal tool wears the growth
// dashboard's design language. The rulebook enforces its "Never" list with a
// test that runs beside the normal ones; this is the plain-CSS equivalent, so
// the look cannot drift back a rule at a time.
//
// DESIGN.md says where every value came from. These are the rules that are
// cheap to break by accident.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const styles = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
// The token blocks are where hex colours are declared; everywhere else they
// are forbidden, because a hex is the same in light and dark.
const components = styles.slice(styles.indexOf('*{box-sizing'));

test('no hex colours in a component', () => {
  const hits = components.match(/#[0-9a-fA-F]{6}\b/g) || [];
  assert.deepStrictEqual(hits, [],
    'a hex is the same in light and dark, so it breaks one of them — add a token instead');
});

test('no gradients, glow or glassmorphism', () => {
  assert.ok(!/linear-gradient|radial-gradient/.test(styles), 'gradients are on the Never list');
  assert.ok(!/backdrop-filter/.test(styles), 'glassmorphism is on the Never list');
});

test('the tokens are the Saras ones, light and dark', () => {
  // A handful of load-bearing values, spot-checked against DESIGN.md's table.
  for (const [name, value] of Object.entries({
    '--bg': '#f4f4f8', '--panel': '#ffffff', '--sidebar': '#fcfcfe',
    '--txt': '#191b1e', '--muted': '#535768', '--faint': '#6a6d80',
    '--line': '#e8e8ee', '--line2': '#dcdce4',
    '--accent': '#3f3de2', '--accent-soft': '#ebebfb', '--accent-ink': '#3532c9',
    '--s1': '#3f3de2', '--s2': '#e2622b', '--s3': '#1a9bb5',
    '--s4': '#c08400', '--s5': '#d6457e', '--s6': '#a35ce8',
    '--radius': '14px', '--radius-control': '8px',
  })) {
    assert.ok(new RegExp(`${name}\\s*:\\s*${value}\\b`).test(styles), `${name} must be ${value}`);
  }
  // Dark is designed, not inverted: it has its own graphite surfaces.
  assert.match(styles, /@media \(prefers-color-scheme: dark\)\{ :root:not\(\[data-theme="light"\]\)\{/);
  assert.match(styles, /:root\[data-theme="dark"\]\{/);
  for (const v of ['#0c0c0f', '#18181d', '#121216', '#e8e9ef', '#9494f9'])
    assert.ok(styles.includes(v), `the dark block must carry ${v}`);
});

test('Geist is the face, and Inter is gone', () => {
  assert.match(html, /family=Geist:wght@[\d;]+&family=Geist\+Mono/);
  // The face, not the word: setInterval is not a typeface.
  assert.ok(!/['"]Inter['"]|family=Inter/.test(html),
    'Inter is on the "do not carry into Saras tools" list');
});

test('cards sit flat with a ring, not with a border and not raised', () => {
  const card = styles.match(/\n  \.card\{[^}]*\}/)[0];
  assert.match(card, /box-shadow:var\(--elev-tile\)/);
  assert.match(card, /border:0/);
  assert.match(card, /border-radius:var\(--radius\)/);
});

test('the metric panel is one joined surface, its cells split by hairlines', () => {
  const panel = styles.match(/\n  \.kpanel\{[^}]*\}/)[0];
  assert.match(panel, /background:var\(--panel\)/);
  assert.match(panel, /box-shadow:var\(--elev-tile\)/);
  assert.match(panel, /overflow:hidden/, 'so the cell hairlines are clipped at the panel edge');
  const tile = styles.match(/\n  \.ktile\{[^}]*\}/)[0];
  assert.match(tile, /box-shadow:-1px 0 0 var\(--line\),0 -1px 0 var\(--line\)/, 'hairlines, not borders');
  assert.match(tile, /border:0/);
  // Every figure on one baseline: the label row reserves two lines.
  assert.match(styles, /\.ktile \.lab\{[^}]*min-height:36px/);
});

test('the table is a quiet ledger', () => {
  const th = styles.match(/\n  th\{[^}]*\}/)[0];
  assert.match(th, /font-size:12px/);
  assert.match(th, /color:var\(--faint\)/);
  assert.match(th, /background:var\(--panel\)/, "the table's own surface, not a tinted band");
  assert.ok(!/text-transform:uppercase/.test(th), 'no uppercase headers');
  // The sort arrow shows on the sorted column and on hover, never on all.
  assert.match(styles, /th:not\(\.sorted\):hover::after/);
  assert.ok(!/tr:nth-child\(even\)\{background/.test(styles), 'no zebra stripes');
  // The total row is semibold over a stronger hairline, with no fill.
  const tfoot = styles.match(/\n  tfoot td\{[^}]*\}/)[0];
  assert.match(tfoot, /font-weight:600/);
  assert.match(tfoot, /border-top:1px solid var\(--line2\)/);
  assert.match(tfoot, /background:var\(--panel\)/);
});

test('a status is a dot beside a word, not a tinted pill', () => {
  const pill = styles.match(/\n  \.pill\{[^}]*\}/)[0];
  assert.match(pill, /background:none/, 'the word carries the colour, not a tint behind it');
  assert.match(styles, /\.stage::before\{background:var\(--faint\)\}/);
  assert.match(styles, /\.stage\.active::before\{background:var\(--good-dot\)\}/);
});

test('no emoji as an icon: the rail and the tiles draw SVG', () => {
  // Emoji were the last of the older internal look. The rail's sixteen rows,
  // the search and the two action tiles all draw inline stroke SVG now.
  const icons = html.match(/<svg class="ico"/g) || [];
  assert.ok(icons.length >= 16, `expected every rail row to carry an SVG icon, found ${icons.length}`);
  // And nowhere else on the page either: a label, a heading or a button that
  // picks one up again fails here rather than at a glance months later.
  const emoji = [...new Set([...html].filter(c => c.codePointAt(0) > 0x1F000))];
  assert.deepStrictEqual(emoji, [], 'no emoji anywhere in the page');
});

test('brand indigo is for actions, focus and selection only', () => {
  // The focus ring is the kit's 2px primary, and the selected rail row is a
  // tinted fill with brand-coloured text — never a bar on the edge.
  assert.match(styles, /:focus-visible\{outline:2px solid var\(--accent\);outline-offset:2px\}/);
  assert.match(styles, /\.nav-item\.active\{background:var\(--accent-soft\);color:var\(--accent-ink\);font-weight:600\}/);
  assert.ok(!/border-left:\s*\d+px solid var\(--accent\)/.test(styles), 'no coloured bar on a row edge');
});

test('colour follows the entity, and no two names in one list look alike', () => {
  const a = html.indexOf('const entSlot');
  const b = html.indexOf('const pgCell');
  assert.ok(a > -1 && b > a, 'the entity palette must sit where the test expects');
  const { entColors, entColor } = new Function(
    "const COLORS=['c1','c2','c3','c4','c5','c6'];" + html.slice(a, b) + ';return {entColors, entColor};')();
  // The same name is the same colour every time it is asked for.
  assert.strictEqual(entColor('Engineering'), entColor('Engineering'));
  // Six names in one list get six different colours, whatever they hash to.
  const six = ['org', 'Consulting', 'IT', 'Engineering', 'GTM', 'DE'];
  assert.strictEqual(new Set(six.map(n => entColors(six).get(n))).size, 6);
  // And a seventh does not silently repeat one of its neighbours' colours.
  const seven = [...six, 'Sales'];
  const got = entColors(seven);
  assert.strictEqual(new Set(seven.slice(0, 6).map(n => got.get(n))).size, 6);
  assert.ok(got.get('Sales'), 'the seventh still gets a colour');
});

test('the chart palette is read from the tokens, not written again as hexes', () => {
  assert.match(html, /\['--s1','--s2','--s3','--s4','--s5','--s6','--s7','--s8'\]/);
  assert.match(html, /Chart\.defaults\.color = tok\('--faint'/);
  assert.match(html, /matchMedia\('\(prefers-color-scheme: dark\)'\)\.addEventListener\('change'/,
    'the palette and the chart chrome are read again when the theme flips');
});
