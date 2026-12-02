import { startOutgoingViewTransition, type OutgoingViewTransition } from '../lib/outgoing-view-transition';
import { flushSync } from 'react-dom';
import { observeTransitionPlayback, type InFlightProbeHandle } from '../lib/in-flight-motion-probe';
import type { MotionLevel } from '../providers/MotionProvider';

export interface ViewTransitionHooks {
  readonly scope?: string;
  readonly onStart?: () => InFlightProbeHandle | undefined;
}

/** Commit once, including when the outgoing decoration cannot be prepared. */
export function updateWithViewTransition(
  update: () => void,
  level: MotionLevel,
  hooks?: ViewTransitionHooks,
): OutgoingViewTransition | undefined {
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
    const transition = startOutgoingViewTransition(commit, { scope: hooks?.scope });
    observeTransitionPlayback(transition, probe);
    void transition.ready.then(() => {
      if (!transition.constrainReadingViewport) return;
      const main = document.getElementById('workbench-content');
      if (!main) return;
      // Fixed actions can appear on either a tab switch or a slide return.
      // Constrain the old body, not the separately fading navigation title.
      const bounds = main.getBoundingClientRect();
      const covered = Number.parseFloat(getComputedStyle(main).scrollPaddingBlockStart) || 0;
      transition.constrainReadingViewport(bounds.top + covered, bounds.bottom);
    }, () => {});
    void transition.updateCallbackDone.catch(() => { if (!committed) commit(); });
    return transition;
  } catch {
    probe?.cancel();
    if (!committed) commit();
  }
}

let slideRequest = 0;

export function slideRouteDirection(from: string, to: string) {
  for (const [parent, child] of [['/yunqi/current', 'calculate'], ['/yunqi/birth', 'birth-classics']]) {
    if (from === parent && to === child) return 'forward';
    if (from === child && to === parent) return 'backward';
  }
}

/** The route and the local edition chooser share a stationary shell and a live incoming page. */
export function slideFade(update: () => void, level: MotionLevel, direction: 'forward' | 'backward', hooks?: ViewTransitionHooks) {
  const html = document.documentElement;
  const request = ++slideRequest;
  const animate = level === 'full' && typeof document.startViewTransition === 'function' &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const finish = () => {
    if (request !== slideRequest) return;
    const scope = html.dataset.viewTransition;
    if (scope === 'slide-fade') delete html.dataset.viewTransition;
    // A theme can supersede this slide, but a later route owns its own direction.
    if (scope !== 'navigation' && scope !== 'navigation-fallback') delete html.dataset.navigationDirection;
  };
  const transition = updateWithViewTransition(() => {
    if (request !== slideRequest) return;
    html.dataset.navigationDirection = direction;
    // Capture the stable outgoing paint before changing inherited route styles.
    html.dataset.viewTransition = 'slide-fade';
    update();
  }, animate ? 'full' : 'off', { ...hooks, scope: 'slide-fade' });
  if (!transition) { finish(); return; }
  void transition.finished.then(finish, finish);
}
