import { describe, expect, it } from 'vitest';
import { phasePoint, phaseProgressArc, segmentClip } from './astrolabe-geometry';

describe('service-ratio drawing geometry', () => {
  it('draws a true beginning and end on phase boundaries, without a visual inset', () => {
    expect(phasePoint('qi', 1, 0)).toEqual({ x: 120, y: 20.75 });
    const end = phasePoint('qi', 1, 1);
    expect(end.x).toBeCloseTo(205.953021, 5);
    expect(end.y).toBeCloseTo(70.375, 5);
    const annualEnd = phasePoint('qi', 6, 1);
    expect(annualEnd.x).toBeCloseTo(120, 8);
    expect(annualEnd.y).toBeCloseTo(20.75, 8);
    expect(phaseProgressArc('qi', 1, 0)).toBeUndefined();
    expect(phaseProgressArc('movement', 1, 1)).toMatch(/^M120 49\.4[0-9]* A70\.6 70\.6 /);
  });
  it('puts 10/60 exactly ten degrees into a sixty-degree qi sector', () => {
    const point = phasePoint('qi', 1, 10 / 60);
    expect(Math.atan2(point.x - 120, 120 - point.y) * 180 / Math.PI).toBeCloseTo(10, 8);
  });
  it('keeps movement and qi geometry independent and finite on invalid decoration input', () => {
    const point = phasePoint('movement', 2, 0.5);
    expect(Math.atan2(point.x - 120, 120 - point.y) * 180 / Math.PI).toBeCloseTo(108, 8);
    expect(phasePoint('qi', 1, Number.NaN)).toEqual(phasePoint('qi', 1, 0));
    expect(phasePoint('qi', 1, 3)).toEqual(phasePoint('qi', 1, 1));
  });
  it('provides percent-based native button hit shapes that scale with the wheel', () => {
    for (const [kind, count] of [['qi', 6], ['movement', 5]] as const) {
      const clips = Array.from({ length: count }, (_, index) => segmentClip(kind, index + 1));
      expect(new Set(clips).size).toBe(count);
      for (const clip of clips) {
        expect(clip).toMatch(/^polygon\(/);
        expect(clip).not.toMatch(/NaN|Infinity|px/);
        expect(clip.split('%').length).toBeGreaterThan(20);
      }
    }
  });
});
