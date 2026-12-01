import {
  evaluateInFlightSample,
  type FrameProbeOutcome,
  type LongAnimationFrameSample,
} from './motion-diagnostics';

export interface InFlightProbeHandle {
  /** Arm the final duration countdown once a deferred animation begins playing. */
  readonly markActive: () => void;
  /** Cancel an interrupted or aborted animation without recording a result. */
  readonly cancel: () => void;
}

export interface SpringSample {
  readonly settled: (frameTime: number) => void;
  readonly cancel: () => void;
}

interface InFlightSample extends InFlightProbeHandle {
  readonly abort: () => void;
  readonly trackTimedMotion: (durationMs: number, deferred?: boolean) => boolean;
  readonly trackSpring: () => SpringSample;
}

export interface InFlightProbeOptions {
  /** Spring-only samples finish from the solver's last frame. */
  readonly durationMs?: number;
  readonly deferred?: boolean;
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
  let timer: ReturnType<typeof setTimeout> | undefined;
  let previous: number | undefined;
  const intervals: number[] = [];
  const loafEntries: LongAnimationFrameSample[] = [];
  let observer: PerformanceObserver | undefined;
  let duration: number | undefined;
  let timedMotionActive = false;
  let completedMotion = false;
  let movingSprings = 0;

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

  function teardown(collectPendingLoaf: boolean): boolean {
    if (stopped) return false;
    stopped = true;
    if (frame !== undefined && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(frame);
    }
    frame = undefined;
    clearTimeout(timer);
    timer = undefined;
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
    return true;
  }

  function finishIfSettled() {
    if (timedMotionActive || movingSprings > 0) return;
    if (!teardown(completedMotion) || !completedMotion) return;
    const outcome = evaluateInFlightSample({
      frameIntervals: intervals,
      longAnimationFrames: loafEntries,
    });
    options.onComplete(outcome);
  }

  function armTimer(delayMs: number, onExpire: () => void) {
    clearTimeout(timer);
    timer = setTimeout(onExpire, delayMs);
  }

  function endTimedMotion(completed: boolean) {
    if (!timedMotionActive) return;
    clearTimeout(timer);
    timedMotionActive = false;
    completedMotion ||= completed;
    finishIfSettled();
  }

  function trackTimedMotion(durationMs: number, deferred = false) {
    // The first timed animation owns the clock, including when a spring
    // started the session first. Additional timed animations keep their own UI lifecycle.
    if (stopped || duration !== undefined) return false;
    duration = durationMs;
    timedMotionActive = true;
    if (deferred) armTimer(Math.max(duration * 5, 1500), () => endTimedMotion(false));
    else armTimer(duration, () => endTimedMotion(true));
    return true;
  }

  if (hasRaf) frame = window.requestAnimationFrame(sample);
  if (options.durationMs !== undefined) trackTimedMotion(options.durationMs, options.deferred);
  return {
    trackTimedMotion,
    markActive() {
      if (stopped || !timedMotionActive || duration === undefined) return;
      armTimer(duration, () => endTimedMotion(true));
    },
    cancel: () => endTimedMotion(false),
    abort: () => { teardown(false); },
    trackSpring() {
      movingSprings++;
      let active = true;
      function end(frameTime?: number) {
        if (stopped || !active) return;
        active = false;
        movingSprings--;
        if (frameTime !== undefined) {
          // The spring's final rAF may run before the observer's rAF.
          recordFrame(frameTime);
          completedMotion = true;
        }
        finishIfSettled();
      }
      return { settled: end, cancel: () => end() };
    },
  };
}
