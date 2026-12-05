/** Drawing tokens aligned with the existing 240-unit YunQiWheel.
 * They describe pixels/angles only, never calendar boundaries or durations.
 * Source: docs/design/current-atmosphere.md. */
export const ASTROLABE = {
  size: 240, center: 120,
  qi: { count: 6, inner: 73, outer: 96, progress: 99.25, gap: 3.3 },
  movement: { count: 5, inner: 54.5, outer: 68.3, progress: 70.6, gap: 3.8 },
  hitSteps: 12,
  ticks: 24, track: 105.2, tickInner: 104, tickMajorInner: 103, tickOuter: 106.9, tickMajorOuter: 108.5,
} as const;

export function polarPoint(radius: number, degrees: number) {
  const radians = (degrees - 90) * Math.PI / 180;
  return {
    x: ASTROLABE.center + radius * Math.sin(degrees * Math.PI / 180),
    y: ASTROLABE.center + radius * Math.sin(radians),
  };
}

export type AstrolabeRing = 'qi' | 'movement';

function phaseAngle(kind: AstrolabeRing, index: number, ratio: number) {
  const progress = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  return (index - 1 + progress) * 360 / ASTROLABE[kind].count;
}

export function phasePoint(kind: AstrolabeRing, index: number, ratio: number) {
  return polarPoint(ASTROLABE[kind].progress, phaseAngle(kind, index, ratio));
}

function arc(radius: number, start: number, end: number) {
  const a = polarPoint(radius, start);
  const b = polarPoint(radius, end);
  return 'M' + a.x + ' ' + a.y + ' A' + radius + ' ' + radius + ' 0 0 1 ' + b.x + ' ' + b.y;
}

export function phaseProgressArc(kind: AstrolabeRing, index: number, ratio: number) {
  const start = phaseAngle(kind, index, 0);
  const end = phaseAngle(kind, index, ratio);
  return end > start ? arc(ASTROLABE[kind].progress, start, end) : undefined;
}

export function phaseRevealArc(kind: AstrolabeRing, index: number) {
  const { inner, outer, gap } = ASTROLABE[kind];
  return arc((inner + outer) / 2, phaseAngle(kind, index, 0) + gap / 2, phaseAngle(kind, index, 1) - gap / 2);
}

/** A real HTML button owns each annular hit area; percent points scale with
 * the SVG and leave the visible gap between segments non-interactive. */
export function segmentClip(kind: AstrolabeRing, index: number): string {
  const ring = ASTROLABE[kind];
  const start = (index - 1) * 360 / ring.count + ring.gap / 2;
  const end = index * 360 / ring.count - ring.gap / 2;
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

export function segmentPath(kind: AstrolabeRing, index: number): string {
  const ring = ASTROLABE[kind];
  const start = (index - 1) * 360 / ring.count + ring.gap / 2;
  const end = index * 360 / ring.count - ring.gap / 2;
  const point = (radius: number, angle: number) => {
    const value = polarPoint(radius, angle);
    return value.x + ' ' + value.y;
  };
  return 'M' + point(ring.outer, start) + ' A' + ring.outer + ' ' + ring.outer + ' 0 0 1 ' + point(ring.outer, end)
    + ' L' + point(ring.inner, end) + ' A' + ring.inner + ' ' + ring.inner + ' 0 0 0 ' + point(ring.inner, start) + ' Z';
}
