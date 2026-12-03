/** Drawing tokens aligned with the existing 240-unit YunQiWheel.
 * They describe pixels/angles only, never calendar boundaries or durations.
 * Source: docs/design/current-atmosphere.md. */
export const ASTROLABE = {
  size: 240, center: 120,
  qi: { count: 6, inner: 84, outer: 108, progress: 112 },
  movement: { count: 5, inner: 62, outer: 78, progress: 80 },
  segmentGap: 3.4, hitSteps: 12,
  ticks: 24, tickInner: 116, tickMajorInner: 114, tickOuter: 119,
  particles: 20,
} as const;

export function polarPoint(radius: number, degrees: number) {
  const radians = (degrees - 90) * Math.PI / 180;
  return {
    x: ASTROLABE.center + radius * Math.sin(degrees * Math.PI / 180),
    y: ASTROLABE.center + radius * Math.sin(radians),
  };
}

export function phasePoint(kind: 'qi' | 'movement', index: number, ratio: number) {
  const ring = ASTROLABE[kind];
  const progress = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  return polarPoint(ring.progress, (index - 1 + progress) * 360 / ring.count);
}

/** A real HTML button owns each annular hit area; percent points scale with
 * the SVG and leave the visible gap between segments non-interactive. */
export function segmentClip(kind: 'qi' | 'movement', index: number): string {
  const ring = ASTROLABE[kind];
  const start = (index - 1) * 360 / ring.count + ASTROLABE.segmentGap / 2;
  const end = index * 360 / ring.count - ASTROLABE.segmentGap / 2;
  const points = [];
  for (const [radius, reverse] of [[ring.outer, false], [ring.inner, true]] as const) {
    for (let step = 0; step <= ASTROLABE.hitSteps; step++) {
      const angle = start + (end - start) * (reverse ? ASTROLABE.hitSteps - step : step) / ASTROLABE.hitSteps;
      const { x, y } = polarPoint(radius, angle);
      points.push((x / ASTROLABE.size * 100).toFixed(4) + '% ' + (y / ASTROLABE.size * 100).toFixed(4) + '%');
    }
  }
  return 'polygon(' + points.join(', ') + ')';
}

export function segmentPath(kind: 'qi' | 'movement', index: number): string {
  const ring = ASTROLABE[kind];
  const start = (index - 1) * 360 / ring.count + ASTROLABE.segmentGap / 2;
  const end = index * 360 / ring.count - ASTROLABE.segmentGap / 2;
  const point = (radius: number, angle: number) => {
    const value = polarPoint(radius, angle);
    return value.x + ' ' + value.y;
  };
  return 'M' + point(ring.outer, start) + ' A' + ring.outer + ' ' + ring.outer + ' 0 0 1 ' + point(ring.outer, end)
    + ' L' + point(ring.inner, end) + ' A' + ring.inner + ' ' + ring.inner + ' 0 0 0 ' + point(ring.inner, start) + ' Z';
}
