import { useLayoutEffect, useRef, type RefObject } from 'react';
import { ArrowUp } from 'lucide-react';
import { BACK_TO_TOP_REVEAL_PX } from '../../lib/scroll-header';
import { useMotionLevel } from '../../providers/MotionProvider';
import { Button } from '../design/Button';

const returnDuration = 780;
const readingRegion = '[data-panel-scroll]';
const unavailable = '[hidden], [inert]';
const clearance = 'data-back-to-top-clearance';

export function BackToTop({ contentRef, visitKey }: {
  readonly contentRef: RefObject<HTMLElement | null>;
  readonly visitKey: string;
}) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const resetVisit = useRef<(() => void) | undefined>(undefined);
  const motion = useMotionLevel();

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const button = buttonRef.current;
    const main = contentRef.current;
    const shell = main?.parentElement;
    if (!anchor || !button || !main || !shell) return;
    const doc = main.ownerDocument;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const hasFrames = typeof requestAnimationFrame === 'function' && typeof cancelAnimationFrame === 'function';
    const listeners = new AbortController();
    let reader: HTMLElement | undefined;
    let readerDirty = true;
    let target: HTMLElement | undefined;
    let returningTo: HTMLElement | undefined;
    let updateFrame: number | undefined;
    let returnFrame: number | undefined;

    const stopReturn = () => {
      if (returnFrame === undefined) return;
      cancelAnimationFrame(returnFrame);
      returnFrame = undefined;
      returningTo = undefined;
      anchor.removeAttribute('data-returning');
    };

    const positionAnchor = () => {
      const bottom = Math.max(0, shell.offsetHeight - main.offsetTop - main.offsetHeight) + 'px';
      if (anchor.style.getPropertyValue('--panel-content-bottom-space') !== bottom) {
        anchor.style.setProperty('--panel-content-bottom-space', bottom);
      }
    };

    const bindReader = (next?: HTMLElement) => {
      if (reader !== next) {
        if (returningTo && returningTo === reader) stopReturn();
        if (reader) resize?.unobserve(reader);
        reader = next;
        if (reader) resize?.observe(reader);
      }
    };

    const hide = (focus: HTMLElement) => {
      if (doc.activeElement === button) focus.focus({ preventScroll: true });
      if (target && target !== main) target.removeAttribute(clearance);
      target = undefined;
      anchor.removeAttribute('data-visible');
      anchor.toggleAttribute('inert', true);
    };

    const update = () => {
      updateFrame = undefined;
      if (readerDirty) {
        readerDirty = false;
        bindReader([...main.querySelectorAll<HTMLElement>(readingRegion)].find(node => !node.closest(unavailable)));
      }
      const readerTop = reader?.scrollTop ?? 0;
      const scroller = reader && readerTop > BACK_TO_TOP_REVEAL_PX ? reader : main;
      const top = scroller === main ? main.scrollTop : readerTop;
      if (top <= BACK_TO_TOP_REVEAL_PX) {
        if (target) hide(target === reader ? target : main);
        return;
      }
      if (target !== scroller) {
        if (target && target !== main) target.removeAttribute(clearance);
        if (scroller !== main) scroller.toggleAttribute(clearance, true);
      }
      const progress = Math.min(1, top / Math.max(1, scroller.scrollHeight - scroller.clientHeight));
      if (!resize || !target) positionAnchor();
      if (!target) {
        anchor.removeAttribute('data-visit-reset');
        anchor.toggleAttribute('data-visible', true);
        anchor.removeAttribute('inert');
      }
      target = scroller;
      const offset = `${(86 - progress * 78).toFixed(1)}%`;
      if (anchor.style.getPropertyValue('--water-offset') !== offset) anchor.style.setProperty('--water-offset', offset);
      anchor.toggleAttribute('data-high-water', progress > 0.56);
    };

    const scheduleUpdate = () => {
      if (!hasFrames) update();
      else if (updateFrame === undefined) updateFrame = requestAnimationFrame(update);
    };
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      if (target) positionAnchor();
      scheduleUpdate();
    }) : undefined;
    const refreshReader = () => {
      readerDirty = true;
      scheduleUpdate();
    };

    const returnToTop = () => {
      const scroller = target;
      if (!scroller || !main.contains(scroller) || scroller.closest(unavailable)) return;
      stopReturn();
      scroller.focus({ preventScroll: true });
      if (motion !== 'full' || reduced?.matches || !hasFrames) {
        scroller.scrollTop = 0;
        scheduleUpdate();
        return;
      }
      const start = scroller.scrollTop;
      const started = performance.now();
      const advance = (now: number) => {
        if (!main.contains(scroller) || scroller.closest(unavailable)) return stopReturn();
        const time = Math.max(0, Math.min(1, (now - started) / returnDuration));
        scroller.scrollTop = start * (1 - time) ** 5;
        if (time < 1) returnFrame = requestAnimationFrame(advance);
        else stopReturn();
      };
      returningTo = scroller;
      anchor.setAttribute('data-returning', '');
      returnFrame = requestAnimationFrame(advance);
    };

    const passiveCapture = { capture: true, passive: true, signal: listeners.signal };
    main.addEventListener('scroll', event => {
      if (event.target === main || event.target === reader) scheduleUpdate();
    }, passiveCapture);
    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'focusin', 'visibilitychange']) {
      doc.addEventListener(event, stopReturn, passiveCapture);
    }
    reduced?.addEventListener?.('change', stopReturn, { signal: listeners.signal });
    button.addEventListener('click', returnToTop, { signal: listeners.signal });
    resize?.observe(main);
    resize?.observe(shell);
    if (!resize) window.addEventListener('resize', scheduleUpdate, { signal: listeners.signal });
    const mutations = typeof MutationObserver === 'function' ? new MutationObserver(refreshReader) : undefined;
    mutations?.observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'inert', 'open'] });
    // A POP or in-area replace can reuse both the panel and the same main
    // element. Never let an old return frame write to the restored offset.
    resetVisit.current = () => {
      stopReturn();
      bindReader();
      // The fixed action area can change on this commit. Keep the previous
      // visit's return button out of it even during the normal scroll fade.
      anchor.setAttribute('data-visit-reset', '');
      hide(main);
      refreshReader();
    };
    return () => {
      resetVisit.current = undefined;
      listeners.abort();
      stopReturn();
      if (updateFrame !== undefined) cancelAnimationFrame(updateFrame);
      resize?.disconnect();
      mutations?.disconnect();
      if (target && target !== main) target.removeAttribute(clearance);
    };
  }, [contentRef, motion]);

  useLayoutEffect(() => { resetVisit.current?.(); }, [contentRef, motion, visitKey]);

  return <div className="panel-back-to-top" ref={anchorRef} inert>
    <Button ref={buttonRef} variant="icon" aria-label="返回顶部">
      <span className="panel-back-to-top__liquid" aria-hidden="true">
        <svg className="panel-back-to-top__wave" viewBox="0 0 240 14" preserveAspectRatio="none">
          <path d="M0 7C20 14 40 0 60 7S100 0 120 7S160 0 180 7S220 0 240 7V14H0Z" />
        </svg>
      </span>
      <ArrowUp className="panel-back-to-top__arrow" aria-hidden="true" />
    </Button>
  </div>;
}
