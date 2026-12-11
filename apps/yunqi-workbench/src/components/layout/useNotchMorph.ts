import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { motionMilliseconds } from '../../lib/motion';
import { nextNotchEpoch, notchContour, notchEar, notchSizes, notchWidth, stepNotchSpring, type NotchMode, type SetNotchFrame } from '../../lib/notch-geometry';

type Motion = 'standard' | 'light' | 'none';
type Contour = ReturnType<typeof notchContour>;
type PaintGuard = { shape: Contour['shape']; ready: Promise<void> };
interface NotchLifecycle {
  readonly onSettled: (mode: NotchMode) => void;
  readonly onCareFailure: () => void;
}

// The shell never uses transforms: only the fixed-size content layers soften and move.
function animateLayer(layer: HTMLElement, entering: boolean, opening: boolean, motion: Motion | 'crossfade', delay: number) {
  const current = getComputedStyle(layer);
  const from = { opacity: current.opacity, filter: current.filter, transform: current.transform };
  const animations = layer.getAnimations?.() ?? [];
  const interrupted = animations.some(animation => animation.playState === 'running');
  if (motion === 'crossfade' && !entering && layer.animate) {
    // Keep the compositor's original transforms and filters. Recreating them
    // from a computed matrix can rerasterize the text even at the same pose.
    const held = layer.getAnimations?.({ subtree: true }) ?? [];
    for (const effect of held) {
      const time = effect.currentTime;
      effect.pause();
      if (time !== null) effect.currentTime = time;
    }
    layer.style.opacity = '0';
    const fade = layer.animate([{ opacity: from.opacity }, { opacity: 0 }], {
      duration: motionMilliseconds(layer, '--notch-content-exit'), easing: 'ease-in-out', fill: 'both',
    });
    const release = () => {
      for (const effect of held) effect.cancel();
      fade.cancel();
    };
    void fade.finished.then(release, release);
    return;
  }
  for (const animation of animations) animation.cancel();
  const standard = motion === 'standard';
  const rows = layer.querySelectorAll<HTMLElement>('[data-notch-row]');
  layer.style.opacity = entering ? '1' : '0';
  if (motion === 'crossfade' && layer.animate) {
    const timing = {
      duration: motionMilliseconds(layer, '--notch-content-exit'), easing: 'ease-in-out',
    };
    // A returning row resumes from the pose held by the outgoing fade.
    for (const row of rows) {
      const running = row.getAnimations?.() ?? [];
      if (!running.length) continue;
      const style = getComputedStyle(row);
      const pose = { opacity: style.opacity, transform: style.transform };
      for (const animation of running) animation.cancel();
      row.animate([pose, { opacity: 1, transform: 'none' }], timing);
    }
    layer.animate([from, { opacity: 1, filter: 'none', transform: 'none' }], timing);
    return;
  }
  if (!standard) {
    for (const row of rows) {
      for (const animation of row.getAnimations?.() ?? []) animation.cancel();
    }
  }
  if (motion === 'none' || !layer.animate) return;
  const easing = entering ? 'cubic-bezier(.2,.8,.2,1)' : 'cubic-bezier(.4,0,1,1)';
  if (motion === 'light') {
    layer.animate([{ opacity: from.opacity }, { opacity: layer.style.opacity }], {
      duration: motionMilliseconds(layer, '--notch-light-fade'), easing,
    });
    return;
  }
  const atRest = { filter: 'blur(0px)', transform: 'translateY(0px) scale(1)' };
  const hidden = {
    filter: `blur(${entering ? 12 : opening ? 6 : 8}px)`,
    transform: entering ? 'translateY(8px) scale(.96)' : opening ? 'translateY(0px) scale(.96)' : 'translateY(0px) scale(1)',
  };
  const start = interrupted ? from
    : { ...(entering ? hidden : atRest), opacity: entering ? '0' : from.opacity };
  const end = { ...(entering ? atRest : hidden), opacity: entering ? '1' : '0' };
  const duration = motionMilliseconds(layer, entering ? '--notch-content-enter' : '--notch-content-exit');
  layer.animate([start, end], { duration, delay, fill: 'backwards', easing });
  if (entering) {
    const stagger = motionMilliseconds(layer, '--notch-content-stagger');
    rows.forEach((row, index) => {
      for (const animation of row.getAnimations?.() ?? []) animation.cancel();
      row.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 200, delay: delay + index * stagger, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    });
  }
}

export function useNotchMorph(buttonRef: RefObject<HTMLButtonElement | null>, target: NotchMode, motion: Motion,
  restoring: boolean, setFrame?: SetNotchFrame, lifecycle?: NotchLifecycle) {
  const { onSettled, onCareFailure } = lifecycle ?? {};
  const [initial] = useState(() => notchContour(notchWidth(notchSizes.compact.width, window.innerWidth), notchSizes.compact.height));
  const [failed, setFailed] = useState(false);
  const [viewport, setViewport] = useState(window.innerWidth);
  const runtime = useRef({
    drawn: initial, content: 'compact' as NotchMode, careGeometry: false, motion,
    width: { value: initial.shape.width, velocity: 0 }, height: { value: initial.shape.height, velocity: 0 },
    flight: null as Promise<void> | null,
    paints: [] as PaintGuard[],
  });
  useLayoutEffect(() => {
    const resized = () => setViewport(window.innerWidth);
    resized();
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);

  useLayoutEffect(() => {
    const button = buttonRef.current;
    if (!button || restoring || failed) return;
    const state = runtime.current;
    const width = notchWidth(notchSizes[target].width, viewport);
    const height = notchSizes[target].height;
    const opening = target !== 'compact';
    const from = state.drawn.shape;
    const careMotion = target === 'care' || state.careGeometry;
    const careClosing = careMotion && target === 'compact';
    state.careGeometry = careMotion;
    const epoch = nextNotchEpoch();
    let active = true;
    let sequence = 0;
    let raf = 0;
    let pending: { width: number; height: number; final: boolean; commit: boolean } | undefined;
    let waiting = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let firstFrame = true;
    const svg = button.querySelector<SVGSVGElement>('.yqt-notch__shell')!;
    const fill = svg.querySelector('[data-shell="fill"]')!;
    const rim = svg.querySelector('[data-shell="rim"]')!;
    const clip = button.querySelector<HTMLElement>('.yqt-notch__clip')!;
    const compact = button.querySelector<HTMLElement>('.yqt-notch__compact')!;
    const preview = button.querySelector<HTMLElement>('.yqt-notch__preview')!;
    const care = button.querySelector<HTMLElement>('.yqt-notch__care');
    const layers = { compact, preview, care };
    const nextLayer = layers[target];
    if (!nextLayer) return;
    const incoming = nextLayer;
    const outgoing = layers[state.content];
    const changed = state.content !== target;
    const motionChanged = state.motion !== motion;
    const reopening = motion === 'standard' && target === 'preview' && button.dataset.motionPhase === 'collapsing';
    // The preview row is centered at its final width. Keep the compact ring
    // until the growing shell can expose the leading edge of the preview row.
    const handoffWidth = reopening ? width - 2 * parseFloat(getComputedStyle(preview).paddingInlineStart) : 0;

    function startContent() {
      firstFrame = false;
      state.content = target;
      state.motion = motion;
      button!.dataset.notchContent = target;
      if (!changed) {
        if (motionChanged) {
          for (const layer of Object.values(layers)) {
            if (layer) animateLayer(layer, layer === incoming, opening, 'none', 0);
          }
        }
        return;
      }
      const transition = (careMotion && motion !== 'none') || (motion === 'standard' && !opening) || reopening ? 'crossfade' : motion;
      const delay = transition === 'standard' && opening ? motionMilliseconds(button!, '--notch-content-delay') : 0;
      if (outgoing) animateLayer(outgoing, false, opening, transition, 0);
      animateLayer(incoming, true, opening, transition, delay);
    }

    // Protect the visible recovery action if a WebView IPC acknowledgement never arrives.
    const watchHost = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => { if (active) setFailed(true); }, 3000);
    };

    function settled() {
      if (firstFrame) startContent();
      state.careGeometry = target === 'care';
      button!.dataset.motionPhase = 'settled';
      onSettled?.(target);
    }
    function received(contour: Contour, final: boolean, commit: boolean) {
      if (!active) return;
      if (commit) { settled(); return; }
      const before = state.drawn.shape;
      const { width, height } = contour.shape;
      const resized = before.width !== width || before.height !== height;
      const pathChanged = state.drawn.path !== contour.path;
      const rimChanged = state.drawn.rim !== contour.rim;
      if (before.width !== width) button!.style.width = width + 'px';
      if (before.height !== height) button!.style.height = height + 'px';
      if (resized) svg.setAttribute('viewBox', [-notchEar, 0, width + 2 * notchEar, height].join(' '));
      if (pathChanged) {
        fill.setAttribute('d', contour.path);
        clip.style.clipPath = 'path("' + contour.path + '")';
      }
      if (rimChanged) rim.setAttribute('d', contour.rim);
      state.drawn = contour;
      if (firstFrame && target !== 'care' && (final || !reopening ||
        (contour.shape.width > before.width && contour.shape.width >= handoffWidth))) startContent();
      if (setFrame && (resized || pathChanged || rimChanged)) {
        // A DOM write is not presentation. Protect the replaced shape across a
        // render opportunity. A second in-flight paint can share the native union
        // without gating ordinary 60 Hz delivery on two callbacks per frame.
        let guard: PaintGuard;
        const ready = new Promise<void>(resolve => {
          requestAnimationFrame(() => requestAnimationFrame(() => {
            const index = state.paints.indexOf(guard);
            if (index !== -1) state.paints.splice(index, 1);
            resolve();
          }));
        });
        guard = { shape: before, ready };
        state.paints.push(guard);
      }
      if (!final) return;
      if (!setFrame) { settled(); return; }
      submit(contour.shape.width, contour.shape.height, true, true);
    }
    function flush() {
      if (!active || !pending) return;
      const paint = pending.commit || state.paints.length >= 2 ? state.paints[0] : undefined;
      const blocked = state.flight ?? paint?.ready;
      if (blocked) {
        if (!waiting) {
          waiting = true;
          if (state.flight) watchHost();
          void blocked.then(() => { clearTimeout(watchdog); waiting = false; flush(); });
        }
        return;
      }
      const frame = pending;
      pending = undefined;
      const { width, height, final, commit } = frame;
      const contour = commit ? state.drawn : notchContour(width, height);
      if (!setFrame) { received(contour, final, commit); return; }
      watchHost();
      const job = setFrame({ epoch, sequence: ++sequence, commit, settledCompact: commit && target === 'compact', shape: contour.shape,
        previous: commit ? undefined : state.drawn.shape,
        earlier: commit ? undefined : state.paints[0]?.shape,
        shadowAlpha: motion === 'standard' && !careMotion ? Math.max(0, Math.min(1, (height - 37.8) / 50.2)) : 0 });
      state.flight = job.then(applied => {
        if (applied) received(contour, final, commit);
        else rejectFrame();
      }, rejectFrame).finally(() => {
        clearTimeout(watchdog);
        state.flight = null;
      });
    }
    function rejectFrame() {
      if (!active) return;
      active = false;
      cancelAnimationFrame(raf);
      if (target === 'care' && onCareFailure) onCareFailure();
      else setFailed(true);
    }
    function submit(width: number, height: number, final: boolean, commit = false) {
      if (pending) {
        pending.width = width;
        pending.height = height;
        pending.final = final;
        pending.commit = commit;
      } else pending = { width, height, final, commit };
      flush();
    }
    const alreadyThere = from.width === width && from.height === height;
    if (alreadyThere && !changed && !motionChanged && !state.flight && button.dataset.motionPhase === 'settled') return;
    button.dataset.motionPhase = opening ? 'expanding' : 'collapsing';
    // An interrupted entrance can already fade inside the painted shell.
    // Hold its ink now, before the first smaller native contour is submitted.
    if (changed && !opening && motion !== 'none' && (careClosing ||
      (motion === 'standard' && preview.getAnimations?.({ subtree: true }).length))) {
      startContent();
    }
    const start = performance.now();
    let last = start;
    const lead = careClosing ? motionMilliseconds(button, '--notch-content-exit')
      : motion === 'standard' && !opening ? 40 : 0;
    const duration = motionMilliseconds(button, opening ? '--notch-light-open' : '--notch-light-close');
    function tick(now: number) {
      if (!active) return;
      const elapsed = now - start - lead;
      let done = false;
      if (elapsed >= 0 && motion === 'standard') {
        const dt = (now - Math.max(last, start + lead)) / 1000;
        let w = stepNotchSpring(state.width, width, opening ? 190 : 260, opening ? 22 : 28, dt);
        if (careMotion && (opening ? state.width.value >= width : state.width.value <= width)) {
          state.width = { value: width, velocity: 0 };
          w = true;
        }
        const h = stepNotchSpring(state.height, height, opening ? 210 : 260, opening ? 23 : 28, dt);
        done = w && h;
      } else if (motion === 'light') {
        const progress = duration ? Math.max(0, Math.min(1, elapsed / duration)) : 1;
        const ease = 1 - (1 - progress) ** 3;
        state.width.value = from.width + (width - from.width) * ease;
        state.height.value = from.height + (height - from.height) * ease;
        state.width.velocity = state.height.velocity = 0;
        done = progress === 1;
      }
      last = now;
      if (elapsed >= 0) submit(state.width.value, state.height.value, done);
      if (!done) raf = requestAnimationFrame(tick);
    }
    // Retarget from the last painted position, retaining momentum on a reversal.
    state.width.value = from.width;
    state.height.value = from.height;
    if (motion === 'none' || alreadyThere) {
      state.width = { value: width, velocity: 0 };
      state.height = { value: height, velocity: 0 };
      submit(width, height, true);
    } else raf = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(raf);
      clearTimeout(watchdog);
    };
  }, [buttonRef, target, motion, restoring, failed, viewport, setFrame, onSettled, onCareFailure]);
  return { initial, failed };
}
