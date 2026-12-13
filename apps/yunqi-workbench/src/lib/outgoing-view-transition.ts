import { createOutgoingVisual } from './outgoing-visual';

export interface OutgoingViewTransition {
  readonly ready: Promise<void>;
  readonly updateCallbackDone: Promise<void>;
  readonly finished: Promise<void>;
  // Only paint that is still visible can seed an interrupted reveal. An input
  // may already have dismissed it to expose the live control's feedback.
  readonly currentClipPath?: string;
  constrainReadingViewport?(top: number, bottom: number): void;
  skipTransition(): void;
}

interface OutgoingPlayback {
  readonly isPlaying: boolean;
  skipTransition(): void;
}

let active: OutgoingPlayback | undefined;

function completion() {
  if (typeof Promise.withResolvers === 'function') return Promise.withResolvers<void>();
  // Embedded browsers without ES2024 Promises keep the same synchronous settlement handles.
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

/** Only one page decoration may own the live surface at a time. */
export function registerOutgoingPlayback(playback: OutgoingPlayback) {
  active?.skipTransition();
  active = playback;
  return () => {
    if (active !== playback) return;
    active = undefined;
    delete document.documentElement.dataset.motionPhase;
  };
}

/** A history commit dismisses prior paint, while a transition preparing that
 * same commit must retain ownership until it can mount and play. */
export function skipActiveOutgoingViewTransition() {
  if (active?.isPlaying) active.skipTransition();
}

// Native document transitions intentionally send every pointer hit to HTML
// while rendering is suppressed, even if no interactive element is captured:
// https://www.w3.org/TR/css-view-transitions-1/#document-additions
// A decorative copy preserves the outgoing paint without suspending the live
// document. Real pointer/focus/drag/default actions need no replay or forwarding.
export function startOutgoingViewTransition(update: () => void, options?: {
  readonly scope?: string;
  readonly variables?: Readonly<Record<string, string>>;
  readonly retargetControl?: HTMLElement;
}): OutgoingViewTransition {
  active?.skipTransition();
  const html = document.documentElement;
  const scope = options?.scope ?? html.dataset.viewTransition ?? 'navigation';
  const visual = createOutgoingVisual(scope);
  const animations: Animation[] = [];
  const pictureAnimations: Animation[] = [];
  const dismissPicture = (event: Event) => {
    // A repeat activation will replace this picture with the complementary
    // clip. Keep its current boundary until that synchronous replacement.
    if ((event.type === 'click' || event.type === 'focusin') && event.target instanceof Node &&
        options?.retargetControl?.contains(event.target)) return;
    visual.host.style.opacity = '0';
    // Invisible old paint has no playback tail. Release its animations now,
    // while any live incoming content keeps its own real completion lifetime.
    for (const animation of pictureAnimations) animation.cancel();
    if (animations.length === pictureAnimations.length) finish();
  };
  // Touch movement can scroll without a wheel or later click. The native
  // scroll fallback also catches scrollbar/keyboard/programmatic movement of
  // a theme's captured page. Route commits restore their own reading position,
  // so their queued scroll notification must not dismiss a fresh transition.
  // Keep touchstart/pointerdown available to the theme's retargeting activation.
  const inputEvents = ['click', 'input', 'focusin', 'wheel', 'touchmove',
    ...(scope === 'theme' ? ['scroll'] : [])];
  const { promise: ready, resolve: resolveReady, reject: rejectReady } = completion();
  const { promise: finished, resolve: resolveFinished } = completion();
  let stopped = false;
  const finish = () => {
    if (stopped) return;
    stopped = true;
    visual.host.remove();
    for (const type of inputEvents) document.removeEventListener(type, dismissPicture, true);
    window.removeEventListener('resize', dismissPicture);
    release();
    resolveFinished();
  };
  const transition: OutgoingViewTransition & OutgoingPlayback = {
    ready,
    updateCallbackDone: Promise.resolve(),
    finished,
    get isPlaying() { return !stopped && animations.length > 0; },
    get currentClipPath() {
      return !stopped && active === transition && visual.host.style.opacity !== '0'
        ? getComputedStyle(visual.picture).clipPath : undefined;
    },
    constrainReadingViewport(top, bottom) {
      if (!stopped) visual.constrainReadingViewport(top, bottom);
    },
    skipTransition() {
      rejectReady(new Error('Decorative transition skipped'));
      for (const animation of animations) animation.cancel();
      finish();
    },
  };
  // An interrupted/faulted decoration is not an unhandled application error.
  void ready.catch(() => {});
  const release = registerOutgoingPlayback(transition);
  try {
    for (const [name, value] of Object.entries(options?.variables ?? {})) visual.picture.style.setProperty(name, value);
    update();
    // A synchronous update can supersede this transition before its picture
    // mounts. Never resume a stopped owner over the newer live transition.
    if (stopped) return transition;
    // Restoring a non-zero scroll offset in mount can flush styles and layout.
    // Include the live entrance in that pass before querying both animations.
    html.dataset.motionPhase = 'playing';
    visual.mount();
    if (stopped) return transition;
    pictureAnimations.push(...visual.picture.getAnimations());
    animations.push(...pictureAnimations);
    if (scope !== 'theme') {
      for (const node of document.querySelectorAll<HTMLElement>('.panel-shell__content, .panel-shell__drilldown .ds-panel-header__text')) {
        animations.push(...node.getAnimations().filter(animation => animation instanceof CSSAnimation &&
          /^(workbench-slide-in|motion-view-)/.test(animation.animationName)));
      }
    }
    if (animations.length === 0) transition.skipTransition();
    else {
      // Capture has already passed for the activation that started this motion.
      // Later edits/controls must paint immediately, without ending the motion
      // sample between a real pointerdown and its following activation.
      for (const type of inputEvents) document.addEventListener(type, dismissPicture, { capture: true, passive: true });
      // The old picture retains captured geometry. New viewport dimensions
      // invalidate it while any visible live entrance keeps its own lifetime.
      window.addEventListener('resize', dismissPicture, { passive: true });
      resolveReady();
      // Visible CSS lifetimes own completion: dismissing old paint cancels
      // only its animations, so an overlapping live entrance can still finish.
      void Promise.allSettled(animations.map(animation => animation.finished)).then(finish);
    }
  } catch (error) {
    transition.skipTransition();
    throw error;
  }
  return transition;
}
