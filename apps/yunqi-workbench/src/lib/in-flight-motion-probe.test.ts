import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startInFlightFrameProbe, supportsLongAnimationFrames } from './in-flight-motion-probe';

interface Entry { duration: number; startTime: number }
const frames = new Map<number, FrameRequestCallback>();
const observe = vi.fn();
const disconnect = vi.fn();
const takeRecords = vi.fn<() => Entry[]>();
let deliver: (entries: Entry[]) => void;
let nextHandle = 0;

function frame(timestamp: number) {
  const pending = [...frames.values()]; frames.clear();
  for (const callback of pending) callback(timestamp);
}
beforeEach(() => {
  vi.useFakeTimers();
  frames.clear(); nextHandle = 0;
  observe.mockReset(); disconnect.mockReset(); takeRecords.mockReset().mockReturnValue([]);
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
    frames.set(++nextHandle, callback); return nextHandle;
  }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn((handle: number) => frames.delete(handle)));
  vi.stubGlobal('PerformanceObserver', class {
    static supportedEntryTypes = ['long-animation-frame'];
    constructor(callback: (list: { getEntries: () => Entry[] }) => void) {
      deliver = entries => callback({ getEntries: () => entries });
    }
    observe = observe;
    disconnect = disconnect;
    takeRecords = takeRecords;
  });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function startTimed({ durationMs, deferred, ...options }: Parameters<typeof startInFlightFrameProbe>[0] & {
  durationMs: number; deferred?: boolean;
}) {
  const session = startInFlightFrameProbe(options);
  if (session) return { ...session, ...session.trackMotion(deferred ? undefined : durationMs) };
}

describe('in-flight sampling and teardown', () => {
  it.each([[80, 'reduced'], [20, 'full']] as const)('collects delivered and pending LoAF %sms until the animation ends', (duration, outcome) => {
    const onComplete = vi.fn(); const onStop = vi.fn();
    const handle = startTimed({ durationMs: 180, onComplete, onStop });
    expect(supportsLongAnimationFrames()).toBe(true);
    expect(observe).toHaveBeenCalledExactlyOnceWith({ type: 'long-animation-frame', buffered: false });
    frame(0); frame(16);
    deliver([{ duration, startTime: 0 }]);
    takeRecords.mockReturnValue([{ duration, startTime: 90 }]);
    vi.advanceTimersByTime(179);
    expect(onComplete).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onComplete).toHaveBeenCalledExactlyOnceWith(outcome);
    expect(takeRecords).toHaveBeenCalledOnce(); expect(disconnect).toHaveBeenCalledOnce();
    expect(onStop).toHaveBeenCalledOnce(); expect(frames.size).toBe(0);
    deliver([{ duration: 1000, startTime: 200 }]);
    handle?.markActive(Promise.resolve()); handle?.cancel(); vi.runAllTimers();
    expect(onComplete).toHaveBeenCalledOnce(); expect(onStop).toHaveBeenCalledOnce();
  });

  it.each([[16, 'full'], [25, 'reduced']] as const)('falls back to rAF timestamps at %sms without LoAF support', (interval, outcome) => {
    vi.stubGlobal('PerformanceObserver', class { static supportedEntryTypes = ['paint']; });
    const onComplete = vi.fn();
    startTimed({ durationMs: 180, onComplete });
    frame(0); for (let index = 1; index <= 5; index++) frame(index * interval);
    vi.advanceTimersByTime(179); expect(onComplete).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(onComplete).toHaveBeenCalledExactlyOnceWith(outcome);
    expect(observe).not.toHaveBeenCalled(); expect(frames.size).toBe(0);
  });

  it('samples until every moving spring settles even if the route is skipped or another spring is resized', () => {
    const onComplete = vi.fn();
    const probe = startTimed({ durationMs: 180, deferred: true, onComplete })!;
    const first = probe.trackSpring();
    const second = probe.trackSpring();
    probe.cancel();
    first.cancel(); first.cancel();
    frame(0); frame(50); vi.advanceTimersByTime(1000);
    expect(onComplete).not.toHaveBeenCalled();
    second.settled(100); second.settled(120);
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('reduced');
    expect(frames.size).toBe(0);
  });

  it('waits for a longer deferred route when the spring began sampling first', async () => {
    const onComplete = vi.fn();
    const probe = startInFlightFrameProbe({ onComplete })!;
    const spring = probe.trackSpring();
    frame(0);
    const route = probe.trackMotion();
    probe.trackMotion(320);
    spring.settled(60);
    vi.advanceTimersByTime(600);
    expect(onComplete).not.toHaveBeenCalled();
    route.markActive(Promise.resolve());
    frame(120); await Promise.resolve();
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('reduced');
  });

  it('records the last frame exactly once when a spring sleeps before the shared observer callback', () => {
    const onComplete = vi.fn();
    const probe = startTimed({ durationMs: 180, onComplete })!;
    const spring = probe.trackSpring();
    frame(0); spring.settled(30); frame(30);
    vi.advanceTimersByTime(180);
    // Counting a second zero interval in the same paint would average 15 ms.
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('reduced');
  });

  it('does not double-count a shared LoAF / rAF long frame', () => {
    const onComplete = vi.fn();
    startTimed({ durationMs: 400, onComplete });
    frame(0); for (let index = 1; index <= 9; index++) frame(index * 16);
    frame(204); deliver([{ duration: 60, startTime: 144 }]);
    vi.advanceTimersByTime(400); expect(onComplete).toHaveBeenCalledExactlyOnceWith('full');
  });

  it('supports LoAF alone when rAF is absent', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    const onComplete = vi.fn();
    startTimed({ durationMs: 180, onComplete });
    takeRecords.mockReturnValue([{ duration: 80, startTime: 0 }]);
    vi.advanceTimersByTime(180); expect(onComplete).toHaveBeenCalledExactlyOnceWith('reduced');
  });

  it.each([true, false])('releases an unobserved timed motion without treating invalid LoAF records as evidence (rAF %s)', raf => {
    if (!raf) vi.stubGlobal('requestAnimationFrame', undefined);
    const onComplete = vi.fn(); const onStop = vi.fn();
    startTimed({ durationMs: 320, onComplete, onStop });
    if (raf) frame(300);
    takeRecords.mockReturnValue([{ duration: NaN, startTime: 0 }, { duration: 0, startTime: 10 }]);
    vi.advanceTimersByTime(320);
    expect(onComplete).not.toHaveBeenCalled();
    expect(onStop).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);
  });

  it('releasing a rejected or skipped participant leaves a concurrent transition sampling', async () => {
    const onComplete = vi.fn();
    const session = startInFlightFrameProbe({ onComplete })!;
    const first = session.trackMotion();
    const second = session.trackMotion();
    first.markActive(Promise.reject(new Error('skipped')));
    await Promise.resolve();
    first.cancel();
    frame(0); frame(80);
    vi.advanceTimersByTime(500); expect(onComplete).not.toHaveBeenCalled();
    second.markActive(Promise.resolve());
    await Promise.resolve();
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('reduced');
  });

  it('discards an aborted snapshot even when preparation outlasts an ordinary animation', () => {
    const onComplete = vi.fn(); const onStop = vi.fn();
    const handle = startTimed({ durationMs: 180, deferred: true, onComplete, onStop });
    vi.advanceTimersByTime(5000); expect(onStop).not.toHaveBeenCalled();
    handle?.cancel();
    expect(onStop).toHaveBeenCalledOnce(); expect(onComplete).not.toHaveBeenCalled();
    expect(disconnect).toHaveBeenCalledOnce(); expect(frames.size).toBe(0);
  });

  it('keeps sampling through slow preparation and until actual native playback ends', async () => {
    const onComplete = vi.fn();
    const handle = startTimed({ durationMs: 180, deferred: true, onComplete });
    // Snapshot preparation outlasts the animation duration.
    frame(0); frame(120); frame(240); vi.advanceTimersByTime(400);
    expect(onComplete).not.toHaveBeenCalled();
    let finish!: () => void;
    handle?.markActive(new Promise<void>(resolve => { finish = resolve; }));
    frame(300); frame(360); vi.advanceTimersByTime(500); expect(onComplete).not.toHaveBeenCalled();
    finish(); await Promise.resolve(); expect(onComplete).toHaveBeenCalledExactlyOnceWith('reduced');
  });

  it('cancels without recording or collecting a partial animation', () => {
    const onComplete = vi.fn(); const onStop = vi.fn();
    const handle = startTimed({ durationMs: 180, onComplete, onStop });
    frame(0); frame(80); deliver([{ duration: 80, startTime: 0 }]);
    handle?.cancel(); handle?.cancel(); vi.runAllTimers();
    expect(onComplete).not.toHaveBeenCalled(); expect(takeRecords).not.toHaveBeenCalled();
    expect(disconnect).toHaveBeenCalledOnce(); expect(onStop).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);
  });

  it.each(['constructor', 'observe'] as const)('uses rAF if the observer %s throws', failure => {
    if (failure === 'constructor') vi.stubGlobal('PerformanceObserver', class {
      static supportedEntryTypes = ['long-animation-frame'];
      constructor() { throw new Error('unsupported'); }
    });
    else observe.mockImplementation(() => { throw new Error('unsupported'); });
    const onComplete = vi.fn();
    expect(() => startTimed({ durationMs: 180, onComplete })).not.toThrow();
    frame(0); frame(25); vi.advanceTimersByTime(180);
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('reduced');
  });

  it('ignores invalid rAF deltas and tolerates observer teardown exceptions', () => {
    const onComplete = vi.fn();
    startTimed({ durationMs: 180, onComplete });
    for (const timestamp of [100, 90, NaN, 0, 16]) frame(timestamp);
    takeRecords.mockImplementation(() => { throw new Error('closed'); });
    disconnect.mockImplementation(() => { throw new Error('closed'); });
    expect(() => vi.advanceTimersByTime(180)).not.toThrow();
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('full'); expect(frames.size).toBe(0);
  });

  it.each([undefined, class { static supportedEntryTypes = undefined; }])('returns undefined without either sampling API', observer => {
    vi.stubGlobal('requestAnimationFrame', undefined); vi.stubGlobal('PerformanceObserver', observer);
    expect(supportsLongAnimationFrames()).toBe(false);
    expect(startTimed({ durationMs: 180, onComplete: vi.fn() })).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('returns undefined if LoAF setup fails and rAF is unavailable', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    observe.mockImplementation(() => { throw new Error('unavailable'); });
    expect(startTimed({ durationMs: 180, onComplete: vi.fn() })).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
