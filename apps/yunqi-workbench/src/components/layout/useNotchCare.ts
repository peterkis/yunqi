import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { shichenForLocalTime, type ShichenViewModel } from '../../features/yunqi/presentation/shichen';
import type { NotchMode } from '../../lib/notch-geometry';

export interface DesktopNotchCare {
  claim(): Promise<{ readonly slotId: string; readonly localTime: string } | null>;
  subscribe(notify: (signal: 'ready' | 'cancel') => void): Promise<() => void>;
}

interface Notice {
  readonly shichen: ShichenViewModel;
  readonly phase: 'showing' | 'returning' | 'dismissed';
}

const DWELL_MS = 6000;
const LEAVE_GRACE_MS = 1000;

export function useNotchCare(source: DesktopNotchCare | undefined, buttonRef: RefObject<HTMLButtonElement | null>) {
  const [notice, setNotice] = useState<Notice>();
  const current = useRef<Notice | undefined>(undefined);
  const hovered = useRef(false);
  const settled = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const deadline = useRef<number | undefined>(undefined);
  const remaining = useRef(0);
  const presentedSlots = useRef(new Set<string>());
  const generation = useRef(0);

  const present = useCallback((next: Notice | undefined) => {
    current.current = next;
    setNotice(next);
  }, []);

  const pause = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (deadline.current === undefined) return;
    remaining.current = Math.max(0, deadline.current - performance.now());
    deadline.current = undefined;
  }, []);

  const resume = useCallback(() => {
    if (hovered.current || !settled.current || current.current?.phase !== 'showing' || timer.current !== undefined) return;
    deadline.current = performance.now() + remaining.current;
    timer.current = setTimeout(() => {
      pause();
      settled.current = false;
      if (current.current?.phase === 'showing') present({ ...current.current, phase: 'returning' });
    }, remaining.current);
  }, [pause, present]);

  const dismiss = useCallback(() => {
    generation.current++;
    pause();
    settled.current = false;
    const button = buttonRef.current;
    // A batched cancel may prevent care from ever committing. An already idle
    // compact contour will not emit another settlement to release that notice.
    if (button?.dataset.state === 'compact' && button.dataset.motionPhase === 'settled') {
      present(undefined);
    } else if (current.current && current.current.phase !== 'dismissed') {
      present({ ...current.current, phase: 'dismissed' });
    }
  }, [buttonRef, pause, present]);

  const onSettled = useCallback((mode: NotchMode) => {
    if (mode === 'care' && current.current?.phase === 'showing') {
      settled.current = true;
      resume();
    } else if (mode === 'compact' && current.current?.phase !== 'showing' && current.current) {
      present(undefined);
    }
  }, [present, resume]);

  useEffect(() => {
    if (!source) return;
    let active = true;
    let pending = false;
    let unlisten: (() => void) | undefined;
    const canClaim = () => {
      const button = buttonRef.current;
      return active && !document.hidden && !hovered.current && !current.current &&
        button?.closest('[data-panel-phase]')?.getAttribute('data-panel-phase') === 'collapsed' &&
        button.dataset.state === 'compact' && button.dataset.motionPhase === 'settled' && !button.hasAttribute('data-error');
    };
    const claim = async () => {
      if (pending || !canClaim()) return;
      pending = true;
      const version = generation.current;
      try {
        const offer = await source.claim();
        if (!offer || presentedSlots.current.has(offer.slotId) || version !== generation.current || !canClaim()) return;
        const shichen = shichenForLocalTime(offer.localTime);
        if (!shichen) return;
        presentedSlots.current.add(offer.slotId);
        remaining.current = DWELL_MS;
        present({ shichen, phase: 'showing' });
      } catch { /* A later native availability signal can try again. */ }
      finally { pending = false; }
    };
    void source.subscribe(signal => {
      if (!active) return;
      if (signal === 'ready') void claim();
      else dismiss();
    }).then(unsubscribe => {
      if (!active) { unsubscribe(); return; }
      unlisten = unsubscribe;
      void claim();
    }, () => { /* The notice is optional if the host cannot subscribe. */ });
    const visibility = () => { if (document.hidden) dismiss(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('resize', dismiss);
    return () => {
      active = false;
      unlisten?.();
      pause();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('resize', dismiss);
    };
  }, [buttonRef, dismiss, pause, present, source]);

  return {
    notice, onSettled, dismiss,
    enter() {
      const item = current.current;
      if (hovered.current) return item !== undefined;
      hovered.current = true;
      if (!item) return false;
      pause();
      if (item.phase === 'returning') {
        remaining.current = LEAVE_GRACE_MS;
        present({ ...item, phase: 'showing' });
      }
      return true;
    },
    leave() {
      hovered.current = false;
      if (!current.current) return false;
      remaining.current = Math.max(remaining.current, LEAVE_GRACE_MS);
      resume();
      return true;
    },
  };
}
