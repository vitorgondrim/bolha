// Positions are relative to the search sphere, independent of the Feed camera.
export function layoutExploreOrbs(count, mobile) {
  const coreSize = mobile ? 180 : 240;
  const orbSize = mobile ? 116 : 156;
  const gap = mobile ? 18 : 28;
  const positions = [];
  let radius = (coreSize + orbSize) / 2 + gap;
  while (positions.length < count) {
    const capacity = Math.max(1, Math.floor(Math.PI / Math.asin(Math.min(1, (orbSize + gap) / (2 * radius)))));
    const n = Math.min(capacity, count - positions.length);
    const ring = positions.length === 0 ? 0 : Math.round((radius - (coreSize + orbSize) / 2 - gap) / (orbSize + gap));
    for (let i = 0; i < n; i++) {
      const mobileAngles = mobile && ring === 0
        ? n === 3 ? [-90, 60, 120] : n === 4 ? [-120, -60, 60, 120] : null
        : null;
      const angle = mobileAngles ? mobileAngles[i] * Math.PI / 180
        : -Math.PI / 2 + (ring % 2 ? Math.PI / n : 0) + i * 2 * Math.PI / n;
      positions.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
    }
    radius += orbSize + gap;
  }
  return { positions, coreSize, orbSize };
}

export function clampExplorePan(point, layout, viewport) {
  const extentX = Math.max(layout.coreSize / 2, ...layout.positions.map(p => Math.abs(p.x) + layout.orbSize / 2));
  const extentY = Math.max(layout.coreSize / 2, ...layout.positions.map(p => Math.abs(p.y) + layout.orbSize / 2));
  const maxX = Math.max(viewport.width * .35, extentX - viewport.width / 2 + 24);
  const maxY = Math.max(viewport.height * .35, extentY - viewport.height / 2 + 96);
  return { x: Math.max(-maxX, Math.min(maxX, point.x)), y: Math.max(-maxY, Math.min(maxY, point.y)) };
}
