import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { expect, it, vi } from 'vitest';
import * as geometry from '../../lib/notch-geometry';
import { useNotchMorph } from './useNotchMorph';

it('retains the native union while paint is pending, coalesces dimensions, and preserves the barrier on reversal', async () => {
  vi.useFakeTimers();
  let now = 0;
  let nextHandle = 0;
  const frames = new Map<number, FrameRequestCallback>();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++nextHandle, cb);
    return nextHandle;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const contour = vi.spyOn(geometry, 'notchContour');
  const acks: ((accepted: boolean) => void)[] = [];
  const setFrame = vi.fn<geometry.SetNotchFrame>(() => new Promise(resolve => acks.push(resolve)));
  const advance = async (ms: number) => {
    await act(async () => {
      now += ms;
      const callbacks = [...frames.values()];
      frames.clear();
      for (const cb of callbacks) cb(now);
    });
  };
  const acknowledge = async () => {
    await act(async () => { acks.shift()!(true); });
  };
  function Sample({ target, motion }: { target: 'compact' | 'preview'; motion: 'none' | 'standard' }) {
    const button = useRef<HTMLButtonElement>(null);
    useNotchMorph(button, target, motion, false, setFrame);
    return <button ref={button} data-motion-phase="settled">
      <svg className="yqt-notch__shell"><path data-shell="fill"/><path data-shell="rim"/></svg>
      <span className="yqt-notch__clip"/>
      <span className="yqt-notch__compact"/>
      <span className="yqt-notch__preview"/>
    </button>;
  }
  try {
    const view = render(<Sample target="preview" motion="none"/>);
    const button = view.getByRole('button');
    await acknowledge();
    await advance(16);
    await advance(16);
    expect(setFrame.mock.lastCall?.[0]).toMatchObject({ commit: true, shape: { width: 372 } });
    await acknowledge();
    setFrame.mockClear();
    contour.mockClear();

    view.rerender(<Sample target="compact" motion="standard"/>);
    await advance(66);
    const first = setFrame.mock.calls[0]![0];
    expect(first).toMatchObject({ commit: false, previous: { width: 372, height: 168 } });
    expect(first.shape.width).toBeLessThan(372);
    for (let i = 0; i < 6; i++) await advance(16);
    expect(setFrame).toHaveBeenCalledOnce();
    expect(contour).toHaveBeenCalledOnce();
    expect(button.style.width).toBe('372px');

    await acknowledge();
    expect(button.style.width).toBe(`${first.shape.width}px`);
    const second = setFrame.mock.calls[1]![0];
    expect(second).toMatchObject({ commit: false, previous: first.shape, earlier: { width: 372, height: 168 } });
    expect(second.shape.width).toBeLessThan(first.shape.width);
    await acknowledge();
    await advance(16);
    expect(setFrame).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(setFrame).toHaveBeenCalledTimes(2); // a timer is not a rendering opportunity
    view.rerender(<Sample target="preview" motion="none"/>);
    expect(setFrame).toHaveBeenCalledTimes(2);
    await advance(16);
    const reversed = setFrame.mock.calls[2]![0];
    expect(reversed.epoch).toBeGreaterThan(first.epoch);
    expect(reversed).toMatchObject({ commit: false, previous: second.shape, shape: { width: 372, height: 168 } });
    expect(reversed.earlier).toBeUndefined();
    await acknowledge();
    await advance(16);
    expect(setFrame).toHaveBeenCalledTimes(3);
    await advance(16);
    expect(setFrame.mock.lastCall?.[0]).toMatchObject({ commit: true, shape: { width: 372, height: 168 } });
    await acknowledge();
    expect(button).toHaveAttribute('data-motion-phase', 'settled');
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});
