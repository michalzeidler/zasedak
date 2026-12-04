const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let helpers;
test('desk layout helpers preserve grid dimensions and normalize saved coordinates', async () => {
  helpers = await import('../desk-layout.mjs');
  const layout = helpers.createGridLayout(5, 3);
  assert.equal(layout.length, 15);
  assert.deepEqual([layout[0].x, layout[0].y], [1 / 6, 0.1]);
  assert.equal(new Set(layout.map(desk => desk.id)).size, 15);

  const normalized = helpers.normalizeLayout([{ id:'x', x:0.333, y:0.667, rotation:450 }]);
  assert.deepEqual(normalized, [{ id:'x', x:0.35, y:0.65, rotation:90 }]);
  assert.equal(helpers.normalizeLayout(null).length, 0);
});

test('desk positions stay snapped within the classroom canvas', async () => {
  helpers ||= await import('../desk-layout.mjs');
  assert.equal(helpers.clampDeskPosition(-1), 0.08);
  assert.equal(helpers.clampDeskPosition(0.733), 0.75);
  assert.equal(helpers.clampDeskPosition(2), 0.92);
  const added = helpers.findOpenDeskPosition(helpers.createGridLayout(1, 1));
  assert.notDeepEqual([added.x, added.y], [0.5, 0.5]);
  assert.equal(added.rotation, 0);
});

test('the main seating page loads absolute-positioning styles for saved layouts', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  assert.match(html, /href="\.\/styles\.css"/);
  assert.match(css, /\.desk-grid\.layout-canvas\{[^}]*position:relative/);
  assert.match(css, /\.layout-desk\{[^}]*position:absolute/);
  assert.match(css, /rotate\(var\(--desk-rotation,0deg\)\)/);
});
