// Coordinates are in logical pixels relative to the top-left of the black body.
// The SVG fill and the Windows hit region are two representations of these same curves.
export const notchSizes = {
  compact: { width: 187.6, height: 36 },
  preview: { width: 372, height: 168 },
};
// Reserve the largest shoulder in the SVG viewport; only its filled path takes pointer input.
export const notchEar = 10;
const compactEar = 7;
type Point = [number, number];

export interface NotchShape {
  width: number;
  height: number;
  radius: number;
  points: Point[];
}
export interface NotchFrame {
  epoch: number;
  sequence: number;
  commit: boolean;
  settledCompact?: boolean;
  shape: NotchShape;
  previous?: NotchShape;
  earlier?: NotchShape;
  shadowAlpha: number;
}
export type SetNotchFrame = (frame: NotchFrame) => Promise<boolean>;
let epoch = 0;
export const nextNotchEpoch = () => ++epoch;

export function notchWidth(width: number, viewport: number) {
  return Math.max(1, Math.min(width, viewport - 2 * notchEar));
}

function cornerRadius(height: number) {
  if (height <= 36) return height / 2;
  if (height <= 88) return 18 + (height - 36) * 18 / 52;
  if (height <= 168) return 36 + (height - 88) * 4 / 80;
  return 40 + Math.min(height - 168, 112) * 4 / 112;
}

export function notchContour(width: number, height: number) {
  const { compact, preview } = notchSizes;
  const expansion = Math.max(0, Math.min(1, (height - compact.height) / (preview.height - compact.height)));
  const ear = compactEar + (notchEar - compactEar) * expansion;
  const radius = Math.min(width / 2, height - ear, cornerRadius(height));
  const points: Point[] = [[-ear, 0]];
  const path = [`M ${-ear} 0`];
  function line(x: number, y: number) {
    points.push([x, y]);
    path.push(`L ${x} ${y}`);
  }
  function cubic(a: Point, b: Point, end: Point) {
    path.push(`C ${a.join(' ')} ${b.join(' ')} ${end.join(' ')}`);
    const start = points[points.length - 1]!;
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      const u = 1 - t;
      points.push([u ** 3 * start[0] + 3 * u ** 2 * t * a[0] + 3 * u * t ** 2 * b[0] + t ** 3 * end[0],
        u ** 3 * start[1] + 3 * u ** 2 * t * a[1] + 3 * u * t ** 2 * b[1] + t ** 3 * end[1]]);
    }
  }
  // Each bottom corner is a two-cubic approximation of a fourth-order superellipse.
  function corner(map: (x: number, y: number) => Point) {
    const a = 0.5 ** 0.25;
    const b = 0.4435901110408307;
    cubic(map(0, b * radius), map(0, (2 * a - 1) * radius), map((1 - a) * radius, a * radius));
    cubic(map((2 - 2 * a) * radius, radius), map((1 - b) * radius, radius), map(radius, radius));
  }
  const control = ear * 0.44771525;
  line(width + ear, 0);
  cubic([width + control, 0], [width, control], [width, ear]);
  line(width, height - radius);
  corner((x, y) => [width - x, height - radius + y]);
  line(radius, height);
  corner((x, y) => [radius - y, height - x]);
  line(0, ear);
  cubic([0, control], [-control, 0], [-ear, 0]);
  // The rim follows the sides and bottom only; the screen edge stays seamless.
  const rim = [`M ${width + ear} 0`, ...path.slice(2)].join(' ');
  path.push('Z');
  return { path: path.join(' '), rim, shape: { width, height, radius, points } satisfies NotchShape };
}

export interface SpringAxis { value: number; velocity: number }

export function stepNotchSpring(axis: SpringAxis, target: number, stiffness: number, damping: number, elapsed: number) {
  // Integrate elapsed wall time in stable substeps (at most 60). A suspended
  // WebView should resume at the endpoint instead of replaying stale movement.
  if (elapsed > 0.25) {
    axis.value = target;
    axis.velocity = 0;
    return true;
  }
  const dt = Math.max(0, elapsed);
  const steps = Math.max(1, Math.ceil(dt * 240));
  const step = dt / steps;
  for (let i = 0; i < steps; i++) {
    axis.velocity += ((target - axis.value) * stiffness - axis.velocity * damping) * step;
    axis.value += axis.velocity * step;
  }
  // Once both the remaining distance and velocity are subpixel, paint the exact
  // endpoint. A long, invisible spring tail would keep submitting native regions.
  if (Math.abs(axis.value - target) >= 0.05 || Math.abs(axis.velocity) >= 0.5) return false;
  axis.value = target;
  axis.velocity = 0;
  return true;
}
