// Run with: node --test
//
// Monthly and annual spend answer different questions — a run-rate is about
// the monthly ones, a renewal budget about the annual ones — and the sheet
// records the cycle on every row. The table could be narrowed by department,
// by stage and by name, but not by the one attribute that separates a $19
// recurring charge from a $20,000 yearly contract.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('the filter bar has a cycle menu', () => {
  assert.match(html, /id="fCycle"/);
  assert.match(html, /All cycles/);
});

test('its options come from the sheet, not a guessed list', () => {
  // Monthly, Annual, Quarterly, One-time and whatever else the sheet holds:
  // a hard-coded list goes stale the first time someone types a new one.
  const a = html.indexOf('function setupTable(');
  const setup = html.slice(a, html.indexOf('\nfunction ', a + 10));
  assert.match(setup, /cycle/i);
  assert.match(setup, /#fCycle/);
});

test('it narrows the pivot like the other filters', () => {
  const a = html.indexOf('function buildPivot(');
  const bp = html.slice(a, html.indexOf('\nfunction ', a + 10));
  assert.match(bp, /filt && filt\.c/, 'buildPivot must take a cycle');
  assert.match(bp, /a\.cycle !== c/, 'the sheet rows carry it as cycle');
  assert.match(bp, /r\.cat !== c/, 'and the spend rows as cat');
});

test('the figures on screen follow it', () => {
  const a = html.indexOf('function draw(){');
  const draw = html.slice(a, html.indexOf('\nfunction ', a + 10));
  assert.match(draw, /#fCycle/);
  assert.ok(/filtered = !!\([^)]*\bc\b/.test(draw),
    'the footer must say "matching" when a cycle is chosen, like any other filter');
});

test('the choice rides in the URL, so a link shows what the sender saw', () => {
  const a = html.indexOf('function routeQuery(){');
  assert.match(html.slice(a, html.indexOf('\n}', a)), /q\.set\('cycle'/);
  assert.match(html, /params\.get\('cycle'\)/);
});

test('it redraws when changed', () => {
  assert.match(html, /\['#fType','#fStage','#fCycle','#fDept'\]/);
});
