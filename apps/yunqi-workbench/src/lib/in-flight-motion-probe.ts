import {
  evaluateInFlightSample,
  type FrameProbeOutcome,
  type LongAnimationFrameSample,
} from './motion-diagnostics';

export interface InFlightProbeHandle {
  /** A transition owns its actual playback lifetime once ready. */
  readonly markActive: (finished: Promise<void>) => void;
  /** Cancel an interrupted or aborted animation without recording a result. */
  readonly cancel: () => void;
}

export interface SpringSample {
  readonly settled: (frameTime: number) => void;
  readonly cancel: () => void;
}

interface InFlightSample {
  readonly abort: () => void;
  readonly trackMotion: (durationMs?: number) => InFlightProbeHandle;
  readonly trackSpring: () => SpringSample;
}

export interface InFlightProbeOptions {
  readonly onComplete: (outcome: FrameProbeOutcome) => void;
  readonly onStop?: () => void;
}

export function supportsLongAnimationFrames(): boolean {
  return typeof PerformanceObserver === 'function'
    && Array.isArray(PerformanceObserver.supportedEntryTypes)
    && PerformanceObserver.supportedEntryTypes.includes('long-animation-frame');
}

/** One-shot invisible probe during a real animation. Uses LoAF + rAF when
 * supported, otherwise rAF intervals only. Timestamps measure rendering
 * performance exclusively and never business time. */
export function startInFlightFrameProbe(options: InFlightProbeOptions): InFlightSample | undefined {
  const hasRaf = typeof window.requestAnimationFrame === 'function';
  const hasLoaf = supportsLongAnimationFrames();
  if (!hasRaf && !hasLoaf) return undefined;

  let stopped = false;
  let frame: number | undefined;
  const participants = new Set<() => void>();
  let previous: number | undefined;
  const intervals: number[] = [];
  const loafEntries: LongAnimationFrameSample[] = [];
  let observer: PerformanceObserver | undefined;
  let completedMotion = false;

  if (hasLoaf) {
    try {
      observer = new PerformanceObserver((list) => {
        if (stopped) return;
        for (const entry of list.getEntries()) {
          loafEntries.push({ duration: entry.duration, startTime: entry.startTime });
        }
      });
      observer.observe({ type: 'long-animation-frame', buffered: false });
    } catch {
      observer = undefined;
    }
  }

  if (!hasRaf && !observer) return undefined;

  function recordFrame(timestamp: number) {
    if (timestamp === previous) return;
    if (previous !== undefined) {
      const delta = timestamp - previous;
      if (Number.isFinite(delta) && delta >= 0) intervals.push(delta);
    }
    previous = timestamp;
  }

  function sample(timestamp: number) {
    if (stopped) return;
    recordFrame(timestamp);
    frame = window.requestAnimationFrame(sample);
  }

  function teardown(collectPendingLoaf: boolean) {
    if (stopped) return;
    stopped = true;
    if (frame !== undefined && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(frame);
    }
    frame = undefined;
    for (const cleanup of participants) cleanup();
    participants.clear();
    if (observer) {
      if (collectPendingLoaf && typeof observer.takeRecords === 'function') {
        try {
          for (const entry of observer.takeRecords()) {
            loafEntries.push({ duration: entry.duration, startTime: entry.startTime });
          }
        } catch { /* Observer teardown must never throw. */ }
      }
      try { observer.disconnect(); } catch { /* Observer teardown must never throw. */ }
      observer = undefined;
    }
    options.onStop?.();
  }

  // Every overlapping motion gets its own completion and cancellation. An
  // interrupted motion cannot close a newer motion's sample.
  function join(cleanup: () => void) {
    participants.add(cleanup);
    return (completed: boolean, frameTime?: number) => {
      if (stopped || !participants.delete(cleanup)) return;
      cleanup();
      // The spring's final rAF may run before the observer's rAF.
      if (frameTime !== undefined) recordFrame(frameTime);
      completedMotion ||= completed;
      if (participants.size > 0) return;
      teardown(completedMotion);
      if (!completedMotion) return;
      // A severely late first paint can settle a spring before two timestamps
      // arrive. No observed interval is not evidence of a smooth animation;
      // release this sample without caching a verdict so the next can retry.
      if (intervals.length === 0 && !loafEntries.some(entry => Number.isFinite(entry.duration) && entry.duration > 0)) return;
      options.onComplete(evaluateInFlightSample({ frameIntervals: intervals, longAnimationFrames: loafEntries }));
    };
  }

  if (hasRaf) frame = window.requestAnimationFrame(sample);
  return {
    abort: () => { teardown(false); },
    trackMotion(duration) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const end = join(() => clearTimeout(timer));
      // Standalone CSS/WAAPI entries have a known duration. Transitions track
      // their actual preparation and playback through their lifecycle promises.
      if (duration !== undefined) timer = setTimeout(() => end(true), duration);
      return {
        markActive(finished) {
          clearTimeout(timer);
          void finished.then(() => end(true), () => end(false));
        },
        cancel: () => end(false),
      };
    },
    trackSpring() {
      const end = join(() => {});
      return { settled: time => end(true, time), cancel: () => end(false) };
    },
  };
}

/** Observe actual playback without delaying any application update. */
export function observeTransitionPlayback(transition: Pick<ViewTransition, 'ready' | 'finished'>, probe: InFlightProbeHandle | undefined) {
  void transition.ready.then(() => probe?.markActive(transition.finished), () => probe?.cancel());
}
