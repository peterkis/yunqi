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
    let position = from;
    let goal = from;
    let resize: ResizeObserver | undefined;
    function cancel() {
      window.cancelAnimationFrame(frame);
      resize?.disconnect();
      listeners.abort();
      cancelReveal = undefined;
    }
    const measure = () => {
      if (listeners.signal.aborted) return;
      const triggerBox = trigger.getBoundingClientRect();
      if (!triggerBox.width && !triggerBox.height) return cancel();
      const targetBox = target.getBoundingClientRect();
      const viewport = scroller.getBoundingClientRect();
      // Short disclosures fit in full. For longer ones keep the trigger (or
      // selected row heading) and the beginning of its content together.
      const top = viewport.top + (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0);
      const bottom = Math.min(viewport.bottom, stickyNotice?.getBoundingClientRect().top ?? viewport.bottom);
      const heading = anchor === target ? targetBox : triggerBox;
      position = scroller.scrollTop;
      goal = position + Math.max(0, Math.min(
        targetBox.bottom - bottom + 8,
        heading.top - top - 8,
      ));
    };
    const advance = (now: number) => {
      if (listeners.signal.aborted) return;
      if (!target.isConnected || trigger.closest('[hidden], [inert]') ||
          !(native ? native.open : trigger.getAttribute('aria-expanded') === 'true')) return cancel();
      start ??= now;
      const progress = duration > 0 ? Math.min(1, (now - start) / duration) : 1;
      // Observe height changes after layout. While styles are animating, rAF
      // only interpolates the last goal. Recheck once for sticky chrome and
      // scroll padding, which can move without changing the target's size.
      if (!resize || progress === 1) measure();
      if (listeners.signal.aborted) return;
      if (goal > position) {
        const eased = progress * progress * (3 - 2 * progress);
        const next = from + (goal - from) * eased;
        if (next > position) {
          position = next;
          scroller.scrollTop = next;
        }
      }
      if (progress < 1) frame = window.requestAnimationFrame(advance);
      else cancel();
    };
    cancelReveal = cancel;
    if (duration > 0 && typeof ResizeObserver !== 'undefined') {
      resize = new ResizeObserver(measure);
      resize.observe(target);
      resize.observe(scroller);
      if (stickyNotice) resize.observe(stickyNotice);
    }
    for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'visibilitychange']) {
      document.addEventListener(name, cancel, { capture: true, passive: true, signal: listeners.signal });
    }
    frame = window.requestAnimationFrame(advance);
  }

  main.addEventListener('click', onClick, true);
  return () => { main.removeEventListener('click', onClick, true); cancelReveal?.(); };
}
