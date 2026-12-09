import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindEditionParallax } from './edition-parallax';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup() {
  const root = document.createElement('div');
  const face = document.createElement('span');
  face.className = 'constitution-edition';
  const layers = ['far', 'middle', 'near'].map(depth => {
    const layer = document.createElement('span');
    layer.dataset.depth = depth;
    return layer;
  });
  const icon = document.createElement('span');
  icon.className = 'constitution-edition-icon';
  face.append(...layers, icon);
  root.append(face);
  const measure = vi.spyOn(face, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 30, 160, 200));
  const finePointer = Object.assign(new EventTarget(), { matches: true });
  const contrast = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', (query: string) => query.includes('pointer') ? finePointer : contrast);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  let now = 0;
  let nextId = 0;
  const frames = new Map<number, FrameRequestCallback>();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) => {
    frames.set(++nextId, draw);
    return nextId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  const dispose = bindEditionParallax(root);
  if (!dispose) throw new Error('Expected animation to be available');

  function step(ms = 1000 / 60) {
    const pending = [...frames.values()];
    frames.clear();
    now += ms;
    pending.forEach(draw => draw(now));
  }

  function finish() {
    for (let index = 0; index < 150 && frames.size > 0; index += 1) step();
    expect(frames.size).toBe(0);
  }

  function pointer(type: string, pointerType = 'mouse') {
    face.dispatchEvent(Object.assign(new Event(type), { pointerType, clientX: 160, clientY: 55, button: 0 }));
  }

  return { face, layers, icon, measure, contrast, hidden, frames, step, finish, pointer, dispose };
}

describe('edition card parallax', () => {
  it('coalesces pointer moves, keeps three depths and stops scheduling after settling', () => {
    const card = setup();
    try {
      card.pointer('pointerenter');
      card.pointer('pointermove');
      expect(card.frames.size).toBe(1);
      expect(card.measure).not.toHaveBeenCalled();
      card.step();
      expect(card.measure).toHaveBeenCalledTimes(1);
      expect(card.icon.style.transform).toBe(card.layers[2].style.transform);
      card.finish();
      expect(card.measure).toHaveBeenCalledTimes(1);
      const positions = card.layers.map(layer => layer.style.transform);
      expect(positions).toEqual(['translate3d(-3px, 2.25px, 0)', 'translate3d(-6px, 4.5px, 0)', 'translate3d(-9.75px, 7.5px, 0)']);
      expect(card.icon.style.transform).toBe(positions[2]);

      card.pointer('pointerleave');
      card.step();
      expect(card.layers[2].style.transform).not.toBe(positions[2]);
      expect(card.layers[2].style.transform).not.toBe('');
      card.finish();
      expect(card.layers.every(layer => layer.style.transform === '')).toBe(true);
      expect(card.icon.style.transform).toBe('');
    } finally {
      card.dispose();
    }
  });

  it('cancels in-flight frames on blur, hidden documents, changed contrast or disposal', () => {
    const card = setup();
    try {
      card.pointer('pointermove', 'touch');
      expect(card.frames.size).toBe(0);
      const stop = [
        () => window.dispatchEvent(new Event('blur')),
        () => { card.hidden.mockReturnValue(true); document.dispatchEvent(new Event('visibilitychange')); },
        () => { card.contrast.matches = true; card.contrast.dispatchEvent(new Event('change')); },
        card.dispose,
      ];
      for (const cancel of stop) {
        card.pointer('pointermove');
        card.pointer('pointerdown');
        card.step();
        expect(card.frames.size).toBe(1);
        expect(card.face).toHaveAttribute('data-pressed');
        cancel();
        expect(card.frames.size).toBe(0);
        expect(card.face).not.toHaveAttribute('data-hovered');
        expect(card.face).not.toHaveAttribute('data-pressed');
        expect(card.layers.every(layer => layer.style.transform === '')).toBe(true);
        expect(card.icon.style.transform).toBe('');
        card.hidden.mockReturnValue(false);
        card.contrast.matches = false;
      }
      card.pointer('pointermove');
      expect(card.frames.size).toBe(0);
    } finally {
      card.dispose();
    }
  });
});
