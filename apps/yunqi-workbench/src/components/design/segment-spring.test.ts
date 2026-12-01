import { afterEach, expect, it, vi } from 'vitest';
import { createSegmentSpring } from './segment-spring';

const rail = { width: 310, insetLeft: 4, insetRight: 4 };

function setup() {
  let now = 0;
  let id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
    frames.set(++id, frame);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const track = document.createElement('nav');
  const indicator = track.appendChild(document.createElement('span'));
  const spring = createSegmentSpring(track, indicator);
  spring.target(4, 100, false, rail);
  function advance(ms = 1000 / 60) {
    now += ms;
    const work = [...frames.values()];
    frames.clear();
    for (const cb of work) cb(now);
  }
  function settle() {
    for (let i = 0; i < 150 && frames.size; i++) advance();
    expect(frames.size).toBe(0);
  }
  return { spring, indicator, track, frames, advance, settle };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('stretches by velocity, conserves volume and settles on the exact CSS geometry', () => {
  const { spring, indicator, frames, advance, settle } = setup();
  expect(frames.size).toBe(0);
  spring.target(206, 100, true, rail);
  for (let i = 0; i < 5; i++) advance();
  const width = 100 * Number(/scale\(([^,]+)/.exec(indicator.style.transform)![1]);
  expect(indicator.style.width).toBe('');
  const scaleY = Number(/scale\([^,]+, ([\d.]+)\)/.exec(indicator.style.transform)![1]);
  expect(width).toBeGreaterThan(115);
  expect(scaleY).toBeLessThan(1);
  expect(width * scaleY ** 2).toBeCloseTo(100, 2);
  spring.target(4, 100, true, rail);
  settle();
  expect(indicator.style.transform).toBe('');
  expect(indicator.style.width).toBe('');
});

it('retains contact on a long hold, rebounds on a fast tap and sleeps as soon as each settles', () => {
  const { spring, frames, indicator, advance, settle } = setup();
  spring.press(true);
  settle();
  expect(indicator.style.transform).toContain('scale(0.978, 0.952)');
  spring.press(false);
  settle();
  spring.press(true);
  spring.press(false);
  expect(frames.size).toBe(1);
  advance();
  expect(indicator.style.transform).not.toContain('scale(1, 1)');
  settle();
});

it('cancels queued frames on resize or teardown and skips stale motion after suspension', () => {
  const { spring, frames, track, indicator, advance } = setup();
  spring.target(206, 100, true, rail);
  advance(600);
  expect(frames.size).toBe(0);
  expect(indicator.style.transform).toBe('');
  spring.press(true);
  spring.target(85, 68, false, rail);
  expect(track.dataset.indicatorAnimated).toBe('false');
  expect(frames.size).toBe(0);
  spring.press(true);
  spring.stop();
  expect(frames.size).toBe(0);
});

it.each([60, 120])('contains both painted edges throughout a full traversal and reversal at %i Hz', hz => {
  const { spring, indicator, advance } = setup();
  let nearestLeft = rail.width;
  let nearestRight = rail.width;
  function sample(target: number, count: number) {
    spring.target(target, 100, true, rail);
    for (let i = 0; i < count; i++) {
      advance(1000 / hz);
      const translation = /translate3d\(([\d.-]+)px/.exec(indicator.style.transform);
      const left = translation ? Number(translation[1]) : target;
      const width = 100 * Number(/scale\(([^,]+)/.exec(indicator.style.transform)?.[1] ?? 1);
      nearestLeft = Math.min(nearestLeft, left);
      nearestRight = Math.min(nearestRight, rail.width - left - width);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + width).toBeLessThanOrEqual(rail.width);
    }
  }
  sample(206, hz);
  sample(4, hz);
  sample(206, Math.round(hz * .15));
  sample(4, hz);
  // Both ends still absorb real overshoot inside the padding.
  expect(nearestLeft).toBeLessThan(rail.insetLeft);
  expect(nearestRight).toBeLessThan(rail.insetRight);
});
