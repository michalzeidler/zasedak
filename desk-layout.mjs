export function createGridLayout(rows, columns) {
  return Array.from({ length: rows * columns }, (_, index) => {
    const row = Math.floor(index / columns);
    const column = index % columns;
    return {
      id: `desk-${index + 1}`,
      x: (column + 0.5) / columns,
      y: (row + 0.5) / rows,
      rotation: 0
    };
  });
}

export function normalizeLayout(layout) {
  if (!Array.isArray(layout)) return [];
  return layout.map((desk, index) => {
    if (!desk || typeof desk !== 'object') return null;
    const rotation = Number.isFinite(desk.rotation) ? ((Math.round(desk.rotation / 90) * 90) % 360 + 360) % 360 : 0;
    return {
      id: typeof desk.id === 'string' && desk.id ? desk.id : `desk-${index + 1}`,
      x: clampDeskPosition(desk.x),
      y: clampDeskPosition(desk.y),
      rotation
    };
  });
}

export function findOpenDeskPosition(layout) {
  let best = { x:0.5, y:0.5, distance:-1 };
  for (let y = 0.1; y <= 0.9; y += 0.1) for (let x = 0.1; x <= 0.9; x += 0.1) {
    const distance = Math.min(...layout.filter(Boolean).map(desk => Math.hypot(desk.x - x, desk.y - y)), 2);
    if (distance > best.distance) best = { x, y, distance };
  }
  return { x:clampDeskPosition(best.x), y:clampDeskPosition(best.y), rotation:0 };
}

export function clampDeskPosition(value, step = 0.05) {
  const numeric = Number.isFinite(value) ? value : 0.5;
  const snapped = Math.round(numeric / step) * step;
  return Math.max(0.08, Math.min(0.92, Number(snapped.toFixed(2))));
}

export function createDeskId() {
  return globalThis.crypto?.randomUUID?.() || `desk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
