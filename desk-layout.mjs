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

export function fitLayoutToBounds(layout, rows, columns, deskAspectRatio = 3.2) {
  const desks = layout
    .map((desk, index) => desk ? { desk, index } : null)
    .filter(Boolean);
  if (!desks.length) {
    return {
      widthRatio:1,
      heightRatio:rows / columns,
      aspectRatio:columns / rows,
      positions:[]
    };
  }

  const deskWidth = 1 / columns;
  const deskHeight = deskWidth / deskAspectRatio;
  const verticalScale = rows / columns;
  const extents = desks.map(({ desk }) => {
    const rotated = desk.rotation % 180 !== 0;
    return {
      x:desk.x,
      y:desk.y * verticalScale,
      width:rotated ? deskHeight : deskWidth,
      height:rotated ? deskWidth : deskHeight
    };
  });
  const minX = Math.min(...extents.map(desk => desk.x - desk.width / 2));
  const maxX = Math.max(...extents.map(desk => desk.x + desk.width / 2));
  const minY = Math.min(...extents.map(desk => desk.y - desk.height / 2));
  const maxY = Math.max(...extents.map(desk => desk.y + desk.height / 2));
  const widthRatio = maxX - minX;
  const heightRatio = maxY - minY;

  return {
    widthRatio,
    heightRatio,
    aspectRatio:widthRatio / heightRatio,
    minX,
    minY,
    verticalScale,
    positions:desks.map(({ desk, index }) => ({
      index,
      x:Number(((desk.x - minX) / widthRatio * 100).toFixed(4)),
      y:Number(((desk.y * verticalScale - minY) / heightRatio * 100).toFixed(4)),
      width:Number((deskWidth / widthRatio * 100).toFixed(4))
    }))
  };
}

export function getPointerOffset(clientX, clientY, elementRect) {
  return {
    x:clientX - (elementRect.left + elementRect.width / 2),
    y:clientY - (elementRect.top + elementRect.height / 2)
  };
}

export function pointerToNormalizedPosition(clientX, clientY, offset, bounds) {
  return {
    x:(clientX - offset.x - bounds.left) / bounds.width,
    y:(clientY - offset.y - bounds.top) / bounds.height
  };
}

export function findOpenDeskPosition(layout) {
  let best = { x:0.5, y:0.5, distance:-1 };
  for (let y = 0.1; y <= 0.9; y += 0.1) for (let x = 0.1; x <= 0.9; x += 0.1) {
    const distance = Math.min(...layout.filter(Boolean).map(desk => Math.hypot(desk.x - x, desk.y - y)), 2);
    if (distance > best.distance) best = { x, y, distance };
  }
  return { x:clampDeskPosition(best.x), y:clampDeskPosition(best.y), rotation:0 };
}

export function clampDeskPosition(value, step = 0.025) {
  const numeric = Number.isFinite(value) ? value : 0.5;
  const snapped = Math.round(numeric / step) * step;
  return Math.max(0.08, Math.min(0.92, Number(snapped.toFixed(3))));
}

export function createDeskId() {
  return globalThis.crypto?.randomUUID?.() || `desk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
