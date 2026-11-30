import { describe, expect, it } from 'vitest';
import { notchContour, notchSizes, notchWidth, stepNotchSpring } from './notch-geometry';

describe('notch geometry', () => {
  it('fits the two ears in the viewport and keeps sampled native points on the mirrored SVG contour', () => {
    expect(notchWidth(372, 320)).toBe(300);
    const { compact, preview } = notchSizes;
    expect(compact).toEqual({ width: 187.6, height: 36 });
    expect(preview).toEqual({ width: 372, height: 168 });
    expect(notchContour(compact.width, compact.height).shape.points[0]![0]).toBe(-7);
    expect(notchContour(preview.width, preview.height).shape.points[0]![0]).toBe(-10);
    for (const [width, height] of [[compact.width, compact.height], [305.5, 72.25], [372, 168], [374, 171]] as const) {
      const { shape } = notchContour(width, height);
      const ear = -shape.points[0]![0];
      expect(ear).toBeGreaterThanOrEqual(7);
      expect(ear).toBeLessThanOrEqual(10);
      expect(shape.points.at(-1)).toEqual([-ear, 0]);
      const xs = shape.points.map(([x]) => x);
      const ys = shape.points.map(([, y]) => y);
      expect(Math.min(...xs)).toBeCloseTo(-ear);
      expect(Math.max(...xs)).toBeCloseTo(width + ear);
      expect(Math.min(...ys)).toBeCloseTo(0);
      expect(Math.max(...ys)).toBeCloseTo(height);
      for (const [x, y] of shape.points) {
        expect(shape.points.some(([otherX, otherY]) =>
          Math.abs(x + otherX - width) < 0.001 && Math.abs(y - otherY) < 0.001)).toBe(true);
      }
    }
  });

  it.each([10, 15, 30, 60, 120])('finishes the standard opening without a subpixel native frame tail at %i Hz', hz => {
    const { compact, preview } = notchSizes;
    const width = { value: compact.width, velocity: 0 };
    const height = { value: compact.height, velocity: 0 };
    for (let i = 0; i < Math.floor(0.85 * hz); i++) {
      stepNotchSpring(width, preview.width, 190, 22, 1 / hz);
      stepNotchSpring(height, preview.height, 210, 23, 1 / hz);
    }
    expect(width).toEqual({ value: preview.width, velocity: 0 });
    expect(height).toEqual({ value: preview.height, velocity: 0 });
  });

  it.each([60, 120])('preserves velocity on reversal and settles after a dropped frame at %i Hz', hz => {
    const axis = { value: notchSizes.compact.width, velocity: 0 };
    for (let frame = 0; frame < hz / 10; frame++) stepNotchSpring(axis, 372, 190, 22, 1 / hz);
    const before = axis.value;
    expect(axis.velocity).toBeGreaterThan(0);
    stepNotchSpring(axis, notchSizes.compact.width, 260, 28, 1 / hz);
    expect(axis.value).toBeGreaterThan(before);
    const skipped = { ...axis };
    const continuous = { ...axis };
    stepNotchSpring(skipped, notchSizes.compact.width, 260, 28, 0.1);
    for (let i = 0; i < 6; i++) stepNotchSpring(continuous, notchSizes.compact.width, 260, 28, 1 / 60);
    expect(skipped).toEqual(continuous);
    expect(stepNotchSpring(axis, notchSizes.compact.width, 260, 28, 1)).toBe(true);
    expect(axis).toEqual({ value: notchSizes.compact.width, velocity: 0 });
  });
});
