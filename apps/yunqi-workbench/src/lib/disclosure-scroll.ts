import { motionMilliseconds } from './motion';
import type { MotionLevel } from '../providers/MotionProvider';

// Track only an explicit activation. Restoring a retained tab or rendering an
// already-open timeline row must never change the reader's scroll position.
export function attachDisclosureScroll(main: HTMLElement, level: MotionLevel) {
  let cancelReveal: (() => void) | undefined;

  function onClick(event: MouseEvent) {
    cancelReveal?.();
    if (typeof window.requestAnimationFrame !== 'function' || event.button !== 0 || !(event.target instanceof Element)) return;
    const trigger = event.target.closest<HTMLElement>('summary, button[aria-expanded="false"][aria-controls]:not([aria-haspopup])');
    if (!trigger || !main.contains(trigger)) return;
    const native = trigger.tagName === 'SUMMARY' ? trigger.closest('details') : null;
    const target = native ?? document.getElementById(trigger.getAttribute('aria-controls') ?? '');
    if (!target || native?.open || !main.contains(target)) return;

    // A stage selected on the overview rail can be several rows below its
    // button. In that case keep the selected row's heading in view.
    const anchor = target.hasAttribute('data-disclosure-row') ? target : trigger;
    const scroller = target.closest<HTMLElement>('[data-panel-scroll], .birth-entry--sheet') ?? main;
    const stickyNotice = scroller.querySelector(':scope > .classics-reading-notice');
    const listeners = new AbortController();
    const from = scroller.scrollTop;
    const duration = level === 'full' ? motionMilliseconds(scroller, '--motion-slow') : 0;
    let frame = 0;
    let start: number | undefined;
    function cancel() {
      window.cancelAnimationFrame(frame);
      listeners.abort();
      cancelReveal = undefined;
    }
    const advance = (now: number) => {
      if (!target.isConnected || !trigger.getClientRects().length ||
          !(native ? native.open : trigger.getAttribute('aria-expanded') === 'true')) return cancel();
      start ??= now;
      const progress = duration > 0 ? Math.min(1, (now - start) / duration) : 1;
      const viewport = scroller.getBoundingClientRect();
      // Short disclosures fit in full. For longer ones keep the trigger (or
      // selected row heading) and the beginning of its content together.
      const top = viewport.top + (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0);
      const bottom = Math.min(viewport.bottom, stickyNotice?.getBoundingClientRect().top ?? viewport.bottom);
      const distance = Math.max(0, Math.min(
        target.getBoundingClientRect().bottom - bottom + 8,
        anchor.getBoundingClientRect().top - top - 8,
      ));
      if (distance > 0) {
        const goal = scroller.scrollTop + distance;
        const eased = progress * progress * (3 - 2 * progress);
        scroller.scrollTop = Math.max(scroller.scrollTop, from + (goal - from) * eased);
      }
      if (progress < 1) frame = window.requestAnimationFrame(advance);
      else cancel();
    };
    cancelReveal = cancel;
    for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'visibilitychange']) {
      document.addEventListener(name, cancel, { capture: true, passive: true, signal: listeners.signal });
    }
    frame = window.requestAnimationFrame(advance);
  }

  main.addEventListener('click', onClick, true);
  return () => { main.removeEventListener('click', onClick, true); cancelReveal?.(); };
}
