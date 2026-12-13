import { useContext, useLayoutEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { PanelExpanded, useSessionVisible } from '../../../components/layout/SessionVisibility';
import { motionMilliseconds } from '../../../lib/motion';
import { createOutgoingSectionVisual } from '../../../lib/outgoing-visual';
import { skipActiveOutgoingViewTransition } from '../../../lib/outgoing-view-transition';
import { restoreReadingScroll, type ReadingScrollPosition } from '../../../lib/scroll-header';
import { restoreScrollTabs } from '../../../lib/scroll-tabs';
import { useMotionInFlightObserver, useMotionLevel } from '../../../providers/MotionProvider';

const motionAttribute = 'data-constitution-review-motion';
const reducedMotion = '(prefers-reduced-motion: reduce)';

function clipToBounds(bounds: Pick<DOMRectReadOnly, 'top' | 'right' | 'bottom' | 'left'>, viewport: DOMRectReadOnly, radius = '0px') {
  const insets = [bounds.top - viewport.top, viewport.right - bounds.right, viewport.bottom - bounds.bottom, bounds.left - viewport.left];
  return `inset(${insets.map(value => `${Math.max(0, value)}px`).join(' ')} round ${radius})`;
}

function capture(main: HTMLElement, source: HTMLElement | null, viewport: DOMRectReadOnly, reviewing: boolean) {
  if (!source) return;
  const { top, left, right, bottom } = main.getBoundingClientRect();
  const covered = Number.parseFloat(getComputedStyle(main).scrollPaddingBlockStart) || 0;
  const reading = { top: top + covered, left, right, bottom };
  const bounds = source.getBoundingClientRect();
  if (!reviewing) {
    const visual = createOutgoingSectionVisual('constitution-review', source, bounds, viewport);
    visual.host.style.clipPath = clipToBounds(reading, viewport);
    visual.picture.style.transformOrigin = `${(left + right) / 2 - viewport.left}px ${reading.top - viewport.top}px`;
    return { visual };
  }

  const listStyle = getComputedStyle(source);
  const frame = { top: Math.max(reading.top, bounds.top), bottom: Math.min(bottom, bounds.bottom), left: bounds.left, right: bounds.right };
  const topRadius = frame.top === bounds.top ? listStyle.borderTopLeftRadius : '0px';
  const bottomRadius = frame.bottom === bounds.bottom ? listStyle.borderBottomLeftRadius : '0px';
  // Answer rows flow vertically. Include both clipped edges and stop at
  // the first row below the viewport before cloning any button subtrees.
  const rows: Element[] = [];
  let firstTop = bounds.top;
  for (const row of source.children) {
    const { top, bottom } = row.getBoundingClientRect();
    if (top >= frame.bottom) break;
    if (bottom <= frame.top) continue;
    if (!rows.length) firstTop = top;
    rows.push(row);
  }
  if (!rows.length) return;
  const visual = createOutgoingSectionVisual('constitution-review', source, bounds, viewport, rows);
  visual.host.style.backgroundColor = listStyle.backgroundColor;
  const mirrors = [...visual.copy.children];
  if (rows[0] !== source.firstElementChild) {
    visual.copy.style.top = `${firstTop - viewport.top}px`;
    (mirrors[0] as HTMLElement).style.borderTop = getComputedStyle(rows[0]).borderTop;
  }
  return { visual, list: { clip: clipToBounds(frame, viewport, `${topRadius} ${topRadius} ${bottomRadius} ${bottomRadius}`), rows: mirrors } };
}

type ReviewFrame = NonNullable<ReturnType<typeof capture>>;

function playMorph(main: HTMLElement, from: ReviewFrame, to: ReviewFrame, buttonClip: string,
  opening: boolean, isToggle: (target: EventTarget | null) => boolean) {
  const result = opening ? from.visual : to.visual;
  const review = opening ? to : from;
  if (!review.list) return;
  const duration = motionMilliseconds(main, '--constitution-review-duration');
  const easing = getComputedStyle(main).getPropertyValue('--constitution-review-ease').trim();
  if (!duration || !easing) return;

  const animations: Animation[] = [];
  const listeners = new AbortController();
  const passiveCapture = { signal: listeners.signal, capture: true, passive: true };
  const play = (element: Element, frames: Keyframe[], curve = easing) => {
    animations.push(element.animate(frames, { duration, easing: curve, fill: 'both' }));
  };
  const stop = () => {
    if (listeners.signal.aborted) return;
    listeners.abort();
    result.host.remove();
    review.visual.host.remove();
    main.removeAttribute(motionAttribute);
    for (const animation of animations) animation.cancel();
  };
  let readingPosition = main.scrollTop;

  try {
    result.mount();
    review.visual.mount();
    const clip = [buttonClip, review.list.clip];
    play(review.visual.host, (opening ? clip : clip.reverse()).map(clipPath => ({ clipPath })));
    const poses = [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0.94)', opacity: 0.25 }];
    // Fade the receding result before the copy leaves the exposed card margins.
    play(result.picture, opening ? [poses[0], { ...poses[1], offset: 0.8 }, { ...poses[1], opacity: 0 }]
      : [{ ...poses[1], opacity: 0 }, { ...poses[1], offset: 0.15 }, poses[0]]);

    const hidden = { opacity: 0, transform: 'translateY(14px)' };
    const shown = { opacity: 1, transform: 'translateY(0)' };
    for (const [index, row] of review.list.rows.entries()) {
      // Keep the reference's 45 ms cadence on the leading rows. Group the tail
      // so the visible list can hand back to its live view in the same 480 ms.
      const start = 0.28 + Math.min(index, 4) * 45 / duration;
      play(row, opening ? [{ ...hidden, offset: 0 }, { ...hidden, offset: start, easing },
        { ...shown, offset: start + 0.34 }, { ...shown, offset: 1 }]
        : [{ ...shown, offset: 0, easing }, { ...hidden, offset: 0.34 }, { ...hidden, offset: 1 }], 'linear');
    }
    main.setAttribute(motionAttribute, '');

    // The live view owns input. End the decoration before unrelated actions
    // paint, but retain it for the two controls that can reverse the morph.
    const onInput = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if ((event.key === 'Escape' && event.target instanceof Node && main.contains(event.target)) ||
            (['Enter', ' '].includes(event.key) && isToggle(event.target))) return;
      } else if (isToggle(event.target)) return;
      stop();
    };
    for (const type of ['pointerdown', 'click', 'keydown']) document.addEventListener(type, onInput, passiveCapture);
    for (const type of ['wheel', 'touchmove']) main.addEventListener(type, stop, passiveCapture);
    main.addEventListener('scroll', () => { if (main.scrollTop !== readingPosition) stop(); }, passiveCapture);
    window.addEventListener('blur', stop, { signal: listeners.signal });
    for (const type of ['resize', 'popstate']) window.addEventListener(type, stop, passiveCapture);
    document.addEventListener('visibilitychange', stop, passiveCapture);
    const finished = Promise.all(animations.map(animation => animation.finished)).then(() => undefined);
    return { stop, finished, reverse() {
      readingPosition = main.scrollTop;
      for (const animation of animations) animation.reverse();
    } };
  } catch {
    stop();
  }
}

export function useConstitutionReviewMotion(form: RefObject<HTMLFormElement | null>, trigger: RefObject<HTMLButtonElement | null>, enabled: boolean) {
  const visible = useSessionVisible();
  const expanded = useContext(PanelExpanded);
  const level = useMotionLevel();
  const observe = useMotionInFlightObserver();
  const playback = useRef<ReturnType<typeof playMorph>>(undefined);
  const resultPosition = useRef<(ReadingScrollPosition & { tabsHidden: boolean }) | undefined>(undefined);

  useLayoutEffect(() => {
    const preference = window.matchMedia?.(reducedMotion);
    const stop = () => playback.current?.stop();
    preference?.addEventListener?.('change', stop);
    return () => { preference?.removeEventListener?.('change', stop); stop(); };
  }, [enabled, visible, expanded, level]);

  return (opening: boolean, update: () => void) => {
    const main = form.current?.closest<HTMLElement>('.panel-shell__content');
    const shell = main?.closest<HTMLElement>('.panel-shell');
    if (!main || !shell || !enabled || !visible || !expanded) { update(); return; }
    if (opening) resultPosition.current = {
      scrollTop: main.scrollTop, footerHidden: shell.hasAttribute('data-footer-hidden'), tabsHidden: shell.hasAttribute('data-tabs-hidden'),
    };
    const commit = () => {
      flushSync(update);
      const position = opening ? { scrollTop: 0, footerHidden: false, tabsHidden: false } : resultPosition.current;
      if (!position) return;
      if (main.scrollTop !== position.scrollTop || shell.hasAttribute('data-footer-scroll-transition') ||
          shell.hasAttribute('data-footer-hidden') !== position.footerHidden ||
          shell.hasAttribute('data-header-glass') !== (position.scrollTop > 0)) restoreReadingScroll(main, main, position);
      restoreScrollTabs(main, main.scrollTop, position.tabsHidden);
    };
    if (level !== 'full' || document.hidden || window.matchMedia?.(reducedMotion).matches ||
        typeof main.animate !== 'function' || !globalThis.CSS?.supports?.('clip-path', 'inset(0 round 1px)')) {
      playback.current?.stop();
      commit();
      return;
    }

    const active = playback.current;
    if (active && main.hasAttribute(motionAttribute)) {
      commit();
      try { active.reverse(); } catch { active.stop(); }
      return;
    }
    skipActiveOutgoingViewTransition();
    const viewport = shell.getBoundingClientRect();
    const frame = (reviewing: boolean) => capture(main,
      form.current?.querySelector<HTMLElement>(reviewing ? '.constitution-answer-list' : '.constitution-result-view') ?? null,
      viewport, reviewing);
    const anchor = () => {
      const button = trigger.current;
      const bounds = button?.getBoundingClientRect();
      if (!button || !bounds?.width || !bounds.height) return;
      const radius = Math.min(Number.parseFloat(getComputedStyle(button).borderTopLeftRadius) || 0, bounds.width / 2, bounds.height / 2);
      return clipToBounds(bounds, viewport, `${radius}px`);
    };
    let before: ReviewFrame | undefined;
    const oldAnchor = opening ? anchor() : undefined;
    try { before = frame(!opening); } catch { /* The live destination still renders. */ }
    commit();
    const buttonClip = opening ? oldAnchor : anchor();
    if (!before || !buttonClip) return;
    try {
      const after = frame(opening);
      if (!after) return;
      const current = playMorph(main, before, after, buttonClip, opening, target =>
        target instanceof Element && (Boolean(trigger.current?.contains(target)) ||
          Boolean(shell.querySelector('.panel-shell__drilldown .ds-panel-header > button')?.contains(target))));
      if (!current) return;
      playback.current = current;
      observe?.()?.markActive(current.finished);
      const finish = () => {
        if (playback.current !== current) return;
        playback.current = undefined;
        current.stop();
      };
      void current.finished.then(finish, finish);
    } catch { /* Animation preparation is optional. */ }
  };
}
