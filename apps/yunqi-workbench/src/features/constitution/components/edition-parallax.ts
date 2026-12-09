export const editionDepths = [
  { depth: 'far', distanceX: 4, distanceY: 3, lerp: .065 },
  { depth: 'middle', distanceX: 8, distanceY: 6, lerp: .095 },
  { depth: 'near', distanceX: 13, distanceY: 10, lerp: .14 },
] as const;

const nominalFrameMs = 1000 / 60;
const settleDistance = .025;

function watchCard(card: HTMLElement, canAnimate: () => boolean, signal: AbortSignal) {
  const icon = card.querySelector<HTMLElement>('.constitution-edition-icon');
  const layers = editionDepths.flatMap(config => {
    const element = card.querySelector<HTMLElement>(`[data-depth="${config.depth}"]`);
    if (!element) return [];
    const targets = config.depth === 'near' && icon ? [element, icon] : [element];
    return [{ ...config, targets, x: 0, y: 0 }];
  });
  let pointer: { x: number; y: number } | undefined;
  let targetX = 0;
  let targetY = 0;
  let measure = false;
  let lastFrame = 0;
  let frame: number | undefined;

  function leave() {
    pointer = undefined;
    delete card.dataset.hovered;
    delete card.dataset.pressed;
    targetX = 0;
    targetY = 0;
  }

  function draw(now: number) {
    frame = undefined;
    if (measure && pointer) {
      // Coalesce pointer and layout events into one read before the layer writes.
      const bounds = card.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0 && pointer.x >= bounds.left && pointer.x <= bounds.right &&
        pointer.y >= bounds.top && pointer.y <= bounds.bottom) {
        targetX = 1 - 2 * (pointer.x - bounds.left) / bounds.width;
        targetY = 1 - 2 * (pointer.y - bounds.top) / bounds.height;
      } else {
        leave();
      }
    }
    measure = false;
    const frames = Math.max(0, Math.min(50, now - lastFrame)) / nominalFrameMs;
    lastFrame = now;
    let moving = false;
    for (const layer of layers) {
      const x = targetX * layer.distanceX;
      const y = targetY * layer.distanceY;
      const blend = 1 - Math.pow(1 - layer.lerp, frames);
      let nextX = layer.x + (x - layer.x) * blend;
      let nextY = layer.y + (y - layer.y) * blend;
      if (Math.abs(x - nextX) <= settleDistance && Math.abs(y - nextY) <= settleDistance) {
        nextX = x;
        nextY = y;
      } else {
        moving = true;
      }
      if (nextX === layer.x && nextY === layer.y) continue;
      layer.x = nextX;
      layer.y = nextY;
      const transform = nextX || nextY ? `translate3d(${nextX}px, ${nextY}px, 0)` : '';
      for (const element of layer.targets) element.style.transform = transform;
    }
    if (moving) frame = requestAnimationFrame(draw);
  }

  function wake() {
    if (frame !== undefined) return;
    lastFrame = performance.now();
    frame = requestAnimationFrame(draw);
  }

  function remeasure() {
    if (!pointer) return;
    measure = true;
    wake();
  }

  function reset() {
    leave();
    delete card.dataset.parallax;
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    measure = false;
    for (const layer of layers) {
      layer.x = 0;
      layer.y = 0;
      for (const element of layer.targets) element.style.transform = '';
    }
  }

  function follow(event: PointerEvent) {
    if (event.pointerType !== 'mouse' || !canAnimate()) return;
    if (!pointer) {
      card.dataset.parallax = '';
      card.dataset.hovered = '';
    }
    pointer = { x: event.clientX, y: event.clientY };
    remeasure();
  }

  card.addEventListener('pointerenter', follow, { signal });
  card.addEventListener('pointermove', follow, { signal });
  card.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'mouse' || !pointer) return;
    leave();
    wake();
  }, { signal });
  card.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse') reset();
    else if (event.button === 0 && pointer) card.dataset.pressed = '';
  }, { signal });
  card.addEventListener('pointerup', () => { delete card.dataset.pressed; }, { signal });
  card.addEventListener('pointercancel', reset, { signal });
  card.addEventListener('lostpointercapture', reset, { signal });
  return { remeasure, reset };
}

export function bindEditionParallax(root: HTMLDivElement) {
  if (!window.matchMedia || typeof requestAnimationFrame !== 'function' || typeof cancelAnimationFrame !== 'function') return;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const highContrast = window.matchMedia('(prefers-contrast: more)');
  const canAnimate = () => finePointer.matches && !highContrast.matches && !document.hidden;
  const events = new AbortController();
  const { signal } = events;
  const faces = Array.from(root.querySelectorAll<HTMLElement>('.constitution-edition'));
  const cards = faces.map(face => watchCard(face, canAnimate, signal));
  const reset = () => cards.forEach(card => card.reset());
  const remeasure = () => cards.forEach(card => card.remeasure());
  const syncEnvironment = () => { if (!canAnimate()) reset(); };

  window.addEventListener('scroll', remeasure, { capture: true, passive: true, signal });
  window.addEventListener('resize', remeasure, { passive: true, signal });
  window.addEventListener('blur', reset, { signal });
  document.addEventListener('visibilitychange', syncEnvironment, { signal });
  finePointer.addEventListener?.('change', syncEnvironment, { signal });
  highContrast.addEventListener?.('change', syncEnvironment, { signal });
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(remeasure) : undefined;
  faces.forEach(face => observer?.observe(face));

  return () => {
    events.abort();
    observer?.disconnect();
    reset();
  };
}
