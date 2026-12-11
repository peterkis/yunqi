import { flushSync } from 'react-dom';
import { motionMilliseconds } from '../lib/motion';
import { createOutgoingSectionVisual } from '../lib/outgoing-visual';
import { registerOutgoingPlayback, skipActiveOutgoingViewTransition } from '../lib/outgoing-view-transition';
import type { InFlightProbeHandle } from '../lib/in-flight-motion-probe';
import type { MotionLevel } from '../providers/MotionProvider';
import { getPanelRoute } from './routes';

const currentRoute = '/yunqi/current';
const scope = 'shared-axis';
const reducedMotion = '(prefers-reduced-motion: reduce)';
type Direction = 'forward' | 'backward';
type Destination = 'annual' | 'calculate';
type Picture = ReturnType<typeof capture>;

interface AxisPlayback {
  readonly destination: Destination;
  readonly isPlaying: boolean;
  direction: Direction;
  reverse(update: () => void, direction: Direction): void;
  skipTransition(): void;
}

let active: AxisPlayback | undefined;

export function stopSharedAxisTransition() {
  active?.skipTransition();
}

function readingBounds(main: HTMLElement, panel: DOMRectReadOnly, bounds = main.getBoundingClientRect()) {
  const chrome = Number.parseFloat(getComputedStyle(main).scrollPaddingBlockStart) || 0;
  const top = Math.max(0, bounds.top + chrome - panel.top);
  const bottom = Math.max(0, panel.bottom - bounds.bottom);
  return { clip: `inset(${top}px 0 ${bottom}px)`, top };
}

function capture(main: HTMLElement, panel: HTMLElement, viewport: DOMRectReadOnly, page: 'current' | 'detail') {
  const bounds = main.getBoundingClientRect();
  const { clip, top } = readingBounds(main, viewport, bounds);
  const visual = createOutgoingSectionVisual(scope, main, bounds, viewport);
  visual.host.dataset.axisPage = page;
  // The foreground is an opaque page surface, so only the exposed portion
  // of the receding picture is visible while the two pages overlap.
  const surface = getComputedStyle(panel);
  visual.picture.style.backgroundColor = surface.backgroundColor;
  visual.picture.style.backgroundImage = surface.backgroundImage;
  visual.picture.style.clipPath = clip;
  visual.picture.style.transformOrigin = `50% ${top}px`;
  return { ...visual, clip };
}

export function sharedAxisTransition(update: () => void, level: MotionLevel, destination: Destination, direction: Direction,
  onStart?: () => InFlightProbeHandle | undefined) {
  const main = document.getElementById('workbench-content');
  const panel = main?.closest<HTMLElement>('.panel-shell');
  const preference = window.matchMedia?.(reducedMotion);
  if (!main || !panel || level !== 'full' || preference?.matches || document.hidden ||
      typeof document.startViewTransition !== 'function' || typeof main.animate !== 'function' || panel.hidden) {
    stopSharedAxisTransition();
    flushSync(update);
    return;
  }

  if (active?.destination === destination && active.isPlaying && active.direction !== direction) {
    active.reverse(update, direction);
    return;
  }
  stopSharedAxisTransition();
  skipActiveOutgoingViewTransition();
  const html = document.documentElement;
  const viewport = panel.getBoundingClientRect();
  const duration = motionMilliseconds(main, '--motion-shared-axis');
  const easing = getComputedStyle(main).getPropertyValue('--ease-shared-axis').trim();
  const probe = onStart?.();
  let before: Picture;
  try {
    before = capture(main, panel, viewport, direction === 'forward' ? 'current' : 'detail');
  } catch {
    probe?.cancel();
    flushSync(update);
    return;
  }

  let after: Picture | undefined;
  const animations: Animation[] = [];
  const listeners = new AbortController();
  const options = { capture: true, passive: true, signal: listeners.signal };
  let committing = false;
  const stop = (completed = false) => {
    if (listeners.signal.aborted) return;
    listeners.abort();
    if (!completed) probe?.cancel();
    before.host.remove();
    after?.host.remove();
    main.removeAttribute('data-shared-axis');
    for (const animation of animations) animation.cancel();
    if (html.dataset.viewTransition === scope) {
      delete html.dataset.viewTransition;
      delete html.dataset.navigationDirection;
    }
    if (active === playback) active = undefined;
    release();
  };
  const fit = (clip = readingBounds(main, viewport).clip) => {
    before.host.style.clipPath = clip;
    if (after) after.host.style.clipPath = clip;
  };
  const stillHere = () => main.isConnected && !panel.hidden &&
    panel.dataset.route === (playback.direction === 'forward' ? destination : currentRoute);
  const playback: AxisPlayback = {
    destination, direction,
    get isPlaying() { return !committing && !listeners.signal.aborted && animations.some(animation => animation.playState !== 'finished'); },
    reverse(change, next) {
      committing = true;
      try { flushSync(change); } finally { committing = false; }
      if (listeners.signal.aborted) return;
      playback.direction = next;
      if (!stillHere()) { stop(); return; }
      try {
        html.dataset.navigationDirection = next;
        for (const animation of animations) animation.reverse();
        // Let the route's own scroll and focus restoration commit first.
        queueMicrotask(() => { if (playback.isPlaying) fit(); });
      } catch { stop(); }
    },
    skipTransition: () => stop(),
  };
  const release = registerOutgoingPlayback(playback);
  active = playback;
  flushSync(update);

  queueMicrotask(() => {
    if (listeners.signal.aborted) return;
    if (!stillHere() || !duration || !easing) { stop(); return; }
    try {
      after = capture(main, panel, viewport, direction === 'forward' ? 'detail' : 'current');
      const [current, detail] = direction === 'forward' ? [before, after] : [after, before];
      fit(after.clip);
      main.setAttribute('data-shared-axis', '');
      // Mount both before restoring either scroll offset. A scroll write can
      // flush layout, and the two pictures share the same first frame.
      document.body.append(current.host, detail.host);
      current.restoreScroll();
      detail.restoreScroll();
      const play = (visual: Picture, frames: Keyframe[]) => {
        animations.push(visual.picture.animate(direction === 'forward' ? frames : frames.reverse(), { duration, easing, fill: 'both' }));
      };
      play(current, [{ transform: 'translateX(0%) scale(1)', opacity: 1 }, { transform: 'translateX(-35%) scale(0.96)', opacity: 0.2 }]);
      play(detail, [{ transform: 'translateX(100%)' }, { transform: 'translateX(0%)' }]);
      html.dataset.viewTransition = scope;
      html.dataset.navigationDirection = direction;
      html.dataset.motionPhase = 'playing';

      const releaseOnInput = (event: Event) => {
        if (committing) return;
        const control = event.target instanceof Element ? event.target.closest('button, a[href]') : null;
        const retargets = control instanceof HTMLAnchorElement
          ? control.matches('.current-more__row') && getPanelRoute(control.pathname).id === destination
          : control?.matches('.panel-shell__drilldown .ds-panel-header > button:first-child');
        if (retargets && (!(event instanceof KeyboardEvent) || event.key === 'Enter' || event.key === ' ')) return;
        stop();
      };
      for (const type of ['pointerdown', 'click', 'focusin', 'keydown']) document.addEventListener(type, releaseOnInput, options);
      for (const type of ['wheel', 'touchmove', 'input']) main.addEventListener(type, playback.skipTransition, options);
      window.addEventListener('resize', playback.skipTransition, options);
      window.addEventListener('blur', playback.skipTransition, { signal: listeners.signal });
      document.addEventListener('visibilitychange', playback.skipTransition, options);
      preference?.addEventListener?.('change', playback.skipTransition, { signal: listeners.signal });
      const finished = Promise.all(animations.map(animation => animation.finished)).then(() => stop(true));
      probe?.markActive(finished);
      void finished.catch(() => stop());
    } catch { stop(); }
  });
}
