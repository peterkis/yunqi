import { flushSync } from 'react-dom';
import type { InFlightProbeHandle } from '../lib/in-flight-motion-probe';
import type { MotionLevel } from '../providers/MotionProvider';

export interface ViewTransitionHooks {
  readonly onStart?: () => InFlightProbeHandle | undefined;
}

/** Commit once, including when the browser rejects/skips a transition. */
export function updateWithViewTransition(
  update: () => void,
  level: MotionLevel,
  hooks?: ViewTransitionHooks,
): ViewTransition | undefined {
  let committed = false;
  let probe: InFlightProbeHandle | undefined;
  const commit = () => {
    if (committed) return;
    committed = true;
    // Flush even when update queues a React change and subsequently throws.
    flushSync(update);
  };

  if (level !== 'full' || typeof document.startViewTransition !== 'function') {
    commit();
    return;
  }

  try {
    probe = hooks?.onStart?.();
    const transition = document.startViewTransition(commit);
    // Handle rejection without gating navigation or reading animation completion.
    // Sample through snapshot preparation, but start the animation countdown
    // only once the transition is ready to play.
    void transition.ready.then(
      () => { probe?.markActive(); },
      () => { probe?.cancel(); },
    );
    void transition.updateCallbackDone.catch(() => { if (!committed) commit(); });
    return transition;
  } catch {
    probe?.cancel();
    if (!committed) commit();
  }
}

export const slideFadeDuration = 400;
let slideRequest = 0;

export function isSlideFadeRoute(from: string, to: string) {
  const pairs = [['/yunqi/current', 'calculate'], ['/yunqi/birth', 'birth-classics']];
  return pairs.some(([parent, child]) => (from === parent && to === child) || (from === child && to === parent));
}

/** The route and the local edition chooser share a stationary shell and the same snapshot pair. */
export function slideFade(update: () => void, level: MotionLevel, direction: 'forward' | 'backward', hooks?: ViewTransitionHooks) {
  const html = document.documentElement;
  const request = ++slideRequest;
  const animate = level === 'full' && typeof document.startViewTransition === 'function' &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const main = animate ? document.getElementById('workbench-content') : null;
  const outgoingTop = main?.getBoundingClientRect().top;
  html.dataset.navigationDirection = direction;
  // Clear a prior route's starting-style fallback before a direct swap.
  html.dataset.viewTransition = 'slide-fade';
  const finish = () => {
    if (request !== slideRequest) return;
    html.style.removeProperty('--slide-old-offset');
    html.style.removeProperty('--slide-covered-top');
    const scope = html.dataset.viewTransition;
    if (scope === 'slide-fade') delete html.dataset.viewTransition;
    // A theme can supersede this slide, but a later route owns its own direction.
    if (scope !== 'navigation' && scope !== 'navigation-fallback') delete html.dataset.navigationDirection;
  };
  const transition = updateWithViewTransition(() => {
    if (request === slideRequest) update();
  }, animate ? 'full' : 'off', hooks);
  if (!transition) { finish(); return; }
  void transition.ready.then(() => {
    if (request !== slideRequest || html.dataset.viewTransition !== 'slide-fade' || !main || outgoingTop === undefined) return;
    // The snapshot group occupies the incoming scrollport. An old image captured
    // below the title must keep that origin when the new scrollport runs behind glass.
    const incomingTop = main.getBoundingClientRect().top;
    const covered = Number.parseFloat(getComputedStyle(main).scrollPaddingBlockStart) || 0;
    html.style.setProperty('--slide-old-offset', (outgoingTop - incomingTop) + 'px');
    html.style.setProperty('--slide-covered-top', covered + 'px');
  }, () => {});
  void transition.finished.then(finish, finish);
}
