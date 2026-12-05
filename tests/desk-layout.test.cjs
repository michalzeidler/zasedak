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
  assert.deepEqual(normalized, [{ id:'x', x:0.325, y:0.675, rotation:90 }]);
  assert.equal(helpers.normalizeLayout(null).length, 0);
});

test('desk positions stay snapped within the classroom canvas', async () => {
  helpers ||= await import('../desk-layout.mjs');
  assert.equal(helpers.clampDeskPosition(-1), 0.08);
  assert.equal(helpers.clampDeskPosition(0.733), 0.725);
  assert.equal(helpers.clampDeskPosition(0.7 + 0.025), 0.725);
  assert.equal(helpers.clampDeskPosition(2), 0.92);
  const added = helpers.findOpenDeskPosition(helpers.createGridLayout(1, 1));
  assert.notDeepEqual([added.x, added.y], [0.5, 0.5]);
  assert.equal(added.rotation, 0);
});

test('dragging a desk preserves the cursor grab point, including transformed desk bounds', async () => {
  helpers ||= await import('../desk-layout.mjs');
  const rect = { left:100, top:200, width:120, height:60 };
  const offset = helpers.getPointerOffset(125, 215, rect);
  const bounds = { left:80, top:180, width:400, height:240 };

  assert.deepEqual(helpers.pointerToNormalizedPosition(125, 215, offset, bounds), { x:0.2, y:0.20833333333333334 });
  assert.deepEqual(helpers.pointerToNormalizedPosition(165, 235, offset, bounds), { x:0.3, y:0.2916666666666667 });
});

test('fitted layout scales the canvas to occupied desk bounds but keeps desk size', async () => {
  helpers ||= await import('../desk-layout.mjs');
  const single = helpers.fitLayoutToBounds([{ id:'one', x:0.5, y:0.5, rotation:0 }], 5, 3);
  assert.ok(single.widthRatio < 0.34 && single.widthRatio > 0.33);
  assert.equal(single.positions[0].width, 100);
  assert.equal(single.positions[0].x, 50);
  assert.equal(single.positions[0].y, 50);

  const full = helpers.fitLayoutToBounds(helpers.createGridLayout(5, 3), 5, 3);
  assert.equal(full.positions.length, 15);
  assert.ok(full.widthRatio > single.widthRatio);
  assert.ok(Math.abs(full.positions[0].width - 100 / 3) < 0.001);

  const rotated = helpers.fitLayoutToBounds([{ id:'turned', x:.5, y:.5, rotation:90 }], 5, 3);
  assert.ok(rotated.heightRatio > rotated.widthRatio);
  assert.ok(rotated.positions[0].width > 300);
});

test('the main seating page loads absolute-positioning styles for saved layouts', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  assert.match(html, /href="\.\/styles\.css"/);
  assert.match(css, /\.desk-grid\.layout-canvas\{[^}]*position:relative/);
  assert.match(css, /\.layout-desk\{[^}]*position:absolute/);
  assert.match(css, /rotate\(var\(--desk-rotation,0deg\)\)/);
  assert.match(css, /\.room-card:fullscreen \.room-toolbar[^}]*display:none!important/);
  assert.match(css, /\.room-card:fullscreen \.seating-warnings[^}]*display:none!important/);
  assert.match(css, /\.room-card:fullscreen \.room-actions[^}]*display:none!important/);
  assert.match(css, /\.fullscreen-button svg\{[^}]*top:50%;left:50%[^}]*transform:translate\(-50%,-50%\)/);
  assert.match(css, /\.room-card:fullscreen \.desk-seats \.seat-name\{font-size:clamp\(15px,1\.1vw,19px\)/);
  assert.match(css, /\.room-card:fullscreen \.board\{[^}]*font-size:clamp\(12px,1vw,16px\)/);
  const printCss = fs.readFileSync(path.join(root, 'print.css'), 'utf8');
  assert.match(printCss, /width:\s*min\(100%,\s*calc\(165mm\s*\*\s*var\(--layout-ratio\)\)\)\s*!important/);
  assert.match(printCss, /aspect-ratio:\s*var\(--layout-ratio\)\s*!important/);
  assert.match(printCss, /body\.teacher-print \.layout-desk \.seat-name\s*\{\s*transform:\s*rotate\(180deg\)/);
  assert.doesNotMatch(printCss, /print-desk-width/);
});

test('all app pages use the Z favicon', () => {
  const root = path.join(__dirname, '..');
  for (const page of ['index.html', 'seznamy/index.html', 'sablony/index.html', 'ucebny/index.html', 'admin/index.html', 'reset-password/index.html']) {
    const html = fs.readFileSync(path.join(root, page), 'utf8');
    assert.match(html, /rel="icon" type="image\/svg\+xml" href="(?:\.\.\/|\.\/)assets\/favicon\.svg"/, page);
  }
  const favicon = fs.readFileSync(path.join(root, 'assets/favicon.svg'), 'utf8');
  assert.doesNotMatch(favicon, /<circle/);
  assert.match(favicon, /x="16" y="16" text-anchor="middle" dominant-baseline="central" textLength="23"/);
  assert.match(favicon, /font-family="'Arial Black', Arial, Helvetica, sans-serif" font-size="27" font-style="normal" font-weight="900"/);
  assert.match(favicon, /fill="#00ff00">Z<\/text>/);
});
