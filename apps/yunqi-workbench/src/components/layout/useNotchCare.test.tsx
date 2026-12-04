import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotchMode } from '../../lib/notch-geometry';
import { useNotchCare, type DesktopNotchCare } from './useNotchCare';

const offer = { slotId: '2026-12-04T11', localTime: '2026-12-04T11:04:00+08:00' };

function mount(claim = vi.fn<DesktopNotchCare['claim']>().mockResolvedValue(offer)) {
  const shell = document.createElement('div');
  shell.dataset.panelPhase = 'collapsed';
  const button = document.createElement('button');
  button.dataset.state = 'compact';
  button.dataset.motionPhase = 'settled';
  shell.append(button);
  const ref = { current: button };
  let listener: Parameters<DesktopNotchCare['subscribe']>[0] | undefined;
  const unlisten = vi.fn();
  const source: DesktopNotchCare = { claim, subscribe: async callback => {
    listener = callback;
    return unlisten;
  } };
  const hook = renderHook(() => useNotchCare(source, ref));
  return {
    ...hook, button, shell, claim, unlisten,
    settle(mode: NotchMode) {
      // The real morph commits these attributes before notifying the care hook.
      button.dataset.state = mode;
      button.dataset.motionPhase = 'settled';
      hook.result.current.onSettled(mode);
    },
    signal: (value: 'ready' | 'cancel') => listener?.(value),
  };
}

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('notch care from the desktop host', () => {
  it('starts the six-second reading time only after the native care pose settles', async () => {
    const view = mount();
    await advance(15000);
    expect(view.result.current.notice?.shichen).toMatchObject({ label: '午时', tint: 'noon' });
    expect(view.result.current.notice?.phase).toBe('showing');

    act(() => view.settle('care'));
    await advance(5999);
    expect(view.result.current.notice?.phase).toBe('showing');
    await advance(1);
    expect(view.result.current.notice?.phase).toBe('returning');
    act(() => view.settle('compact'));
    expect(view.result.current.notice).toBeUndefined();
  });

  it('pauses on hover, gives time to read on leave, and catches reentry while narrowing', async () => {
    const view = mount();
    await advance(0);
    act(() => view.settle('care'));
    await advance(5750);
    act(() => { expect(view.result.current.enter()).toBe(true); });
    await advance(8000);
    expect(view.result.current.notice?.phase).toBe('showing');
    act(() => { expect(view.result.current.leave()).toBe(true); });
    await advance(1000);
    expect(view.result.current.notice?.phase).toBe('returning');
    act(() => { view.result.current.enter(); view.settle('care'); });
    await advance(8000);
    expect(view.result.current.notice?.phase).toBe('showing');

    act(() => view.signal('cancel'));
    act(() => { view.result.current.enter(); });
    expect(view.result.current.notice?.phase).toBe('dismissed');
    act(() => view.settle('compact'));
    expect(view.result.current.notice).toBeUndefined();
  });

  it('invalidates a pending host claim on cancellation and unsubscribes on unmount', async () => {
    let complete!: (value: typeof offer) => void;
    const claim = vi.fn<DesktopNotchCare['claim']>(() => new Promise(resolve => { complete = resolve; }));
    const view = mount(claim);
    await advance(0);
    expect(claim).toHaveBeenCalledOnce();
    act(() => view.signal('cancel'));
    await act(async () => complete(offer));
    expect(view.result.current.notice).toBeUndefined();
    view.unmount();
    expect(view.unlisten).toHaveBeenCalledOnce();
  });

  it('accepts unseen slots after a clock rollback while rejecting every already presented slot', async () => {
    const futureOffer = { slotId: '2026-12-05T13', localTime: '2026-12-05T13:04:00+08:00' };
    const nextOffer = { slotId: '2026-12-04T13', localTime: '2026-12-04T13:04:00+08:00' };
    const claim = vi.fn<DesktopNotchCare['claim']>()
      .mockResolvedValueOnce(futureOffer)
      .mockResolvedValueOnce(offer)
      .mockResolvedValueOnce(futureOffer)
      .mockResolvedValueOnce(offer)
      .mockResolvedValueOnce(nextOffer);
    const view = mount(claim);
    await advance(0);
    expect(view.result.current.notice?.phase).toBe('showing');
    act(() => { view.result.current.dismiss(); view.settle('compact'); });

    await act(async () => view.signal('ready'));
    expect(view.result.current.notice?.shichen.label).toBe('午时');
    expect(view.result.current.notice?.phase).toBe('showing');
    act(() => { view.result.current.dismiss(); view.settle('compact'); });

    await act(async () => view.signal('ready'));
    expect(view.result.current.notice).toBeUndefined();
    await act(async () => view.signal('ready'));
    expect(view.result.current.notice).toBeUndefined();
    await act(async () => view.signal('ready'));
    expect(view.result.current.notice?.phase).toBe('showing');
    expect(claim).toHaveBeenCalledTimes(5);
  });

  it('ignores duplicate offers, active previews and native window exit', async () => {
    const view = mount();
    await advance(0);
    act(() => { view.result.current.dismiss(); view.settle('compact'); });
    await act(async () => view.signal('ready'));
    expect(view.claim).toHaveBeenCalledTimes(2);
    expect(view.result.current.notice).toBeUndefined();

    view.button.dataset.state = 'preview';
    await act(async () => view.signal('ready'));
    view.button.dataset.state = 'compact';
    view.shell.dataset.panelPhase = 'notch-exit';
    await act(async () => view.signal('ready'));
    expect(view.claim).toHaveBeenCalledTimes(2);
  });
});
