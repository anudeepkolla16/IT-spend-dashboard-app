// Run with: node --test
//
// The page says which build it is running, and notices when it is stale.
//
// index.html is one static file served with no-store, so a reload normally
// gets the current one. But a deployment-specific Vercel hostname stays live
// for ever and pins one build, and a tab left open all day keeps the build it
// loaded with. Either way the page looked identical to the current one, and
// the only way to tell a change had not arrived was to notice a figure that
// should have changed and had not — which is exactly how it was found.
//
// There is no build step here, so the build cannot be baked into the HTML.
// The API reports it instead: the page records the build of its first sync,
// and a later sync reporting a different one means the page itself is old.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const api = fs.readFileSync(path.join(root, 'api', 'spend-data.js'), 'utf8');

test('the spend-data payload carries the build it was served from', () => {
  assert.match(api, /VERCEL_GIT_COMMIT_SHA/,
    'the API must report the commit it is running, or the page cannot tell which build it has');
  assert.match(api, /build:/, 'the payload needs a build field');
});

test('a missing commit sha does not break the payload', () => {
  // Local `vercel dev` and plain `node` have no VERCEL_GIT_COMMIT_SHA. The
  // field must still be a string, or the page compares undefined with
  // undefined for ever and never notices anything.
  const m = api.match(/const BUILD = ([^;]+);/);
  assert.ok(m, 'BUILD must be a module-level constant so it is computed once');
  const BUILD = new Function('process', 'return ' + m[1])({ env: {} });
  assert.strictEqual(typeof BUILD, 'string');
  assert.ok(BUILD.length > 0, 'an unknown build still needs a name');
});

test('the footer names the build', () => {
  // Shown beside the sheet name, where the sync status already is: the two
  // questions "which sheet did this come from" and "which build am I on" are
  // asked at the same moment, by the same person, for the same reason.
  assert.match(html, /json\.build/, 'the page must read the build out of the payload');
  assert.ok(/syncLabel[^]{0,400}json\.build/.test(html),
    'the build belongs on the sync line in the sidebar footer');
});

test('the page remembers the build it loaded with', () => {
  assert.match(html, /PAGE_BUILD/,
    'the build of the first sync is the page\'s own build, and must be kept');
});

test('a newer build on the server shows a reload prompt', () => {
  assert.match(html, /#staleBuild|staleBuild/,
    'there must be a notice element for a stale page');
  assert.ok(/PAGE_BUILD[^]{0,300}!==[^]{0,120}json\.build|json\.build[^]{0,120}!==[^]{0,300}PAGE_BUILD/.test(html),
    'the page must compare its own build with the one the server reports');
});

test('the reload prompt is not shown when the build is unknown', () => {
  // 'dev' on both sides is not a mismatch, and a sync that fails to report a
  // build at all must not cry wolf.
  assert.ok(/if\s*\(\s*json\.build\s*&&/.test(html) || /json\.build\s*&&\s*PAGE_BUILD/.test(html),
    'a missing build must not count as a change');
});
