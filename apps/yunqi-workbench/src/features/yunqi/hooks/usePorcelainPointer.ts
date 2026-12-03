import { useEffect, useRef, type RefObject } from 'react';

interface PorcelainPointerOptions {
  enabled: boolean;
  paused: boolean;
  revision?: string;
}

/**
 * Supplies pointer light and tilt values without rendering the React owner.
 * Keep the referenced surface stable; apply transforms to a child layer.
 * The caller owns motion/session availability and the numeric CSS tilt limit.
 */
export function usePorcelainPointer(
  ref: RefObject<HTMLElement | null>,
  { enabled, paused, revision }: PorcelainPointerOptions,
): void {
  const refreshConfigurationRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled || paused) return;

    let pendingFrame: number | null = null;
    let bounds: DOMRect | null = null;
    let point: { x: number; y: number; id: number; type: string } | null = null;
    let tiltLimit = 0;
    let configurationDirty = false;
    let resizeObserver: ResizeObserver | null = null;

    const readConfiguration = () => {
      const limit = Number(getComputedStyle(element).getPropertyValue('--fusion-tilt-limit'));
      tiltLimit = Number.isFinite(limit) ? Math.max(0, limit) : 0;
      configurationDirty = false;
    };
    const paint = () => {
      pendingFrame = null;
      if (!point) return;
      if (configurationDirty) readConfiguration();
      bounds ??= element.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        stop();
        return;
      }
      const x = Math.min(bounds.width, Math.max(0, point.x - bounds.left));
      const y = Math.min(bounds.height, Math.max(0, point.y - bounds.top));
      element.style.setProperty('--fusion-pointer-x', `${x}px`);
      element.style.setProperty('--fusion-pointer-y', `${y}px`);
      element.style.setProperty('--fusion-tilt-x', `${(1 - 2 * y / bounds.height) * tiltLimit}deg`);
      element.style.setProperty('--fusion-tilt-y', `${(2 * x / bounds.width - 1) * tiltLimit}deg`);
      element.dataset.pointerActive = 'true';
    };
    const schedule = () => {
      if (point && pendingFrame === null) pendingFrame = requestAnimationFrame(paint);
    };
    const invalidateBounds = () => {
      bounds = null;
      schedule();
    };
    const stop = () => {
      if (pendingFrame !== null) cancelAnimationFrame(pendingFrame);
      pendingFrame = null;
      point = null;
      bounds = null;
      configurationDirty = false;
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerleave', leave);
      element.removeEventListener('pointercancel', leave);
      window.removeEventListener('scroll', invalidateBounds, true);
      window.removeEventListener('resize', invalidateBounds);
      resizeObserver?.disconnect();
      resizeObserver = null;
      element.removeAttribute('data-pointer-active');
      for (const name of ['pointer-x', 'pointer-y', 'tilt-x', 'tilt-y']) {
        element.style.removeProperty(`--fusion-${name}`);
      }
    };
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      element.removeEventListener('pointermove', enter);
      stop();
      bounds = element.getBoundingClientRect();
      readConfiguration();
      point = { x: event.clientX, y: event.clientY, id: event.pointerId, type: event.pointerType };
      element.addEventListener('pointermove', move);
      element.addEventListener('pointerleave', leave);
      element.addEventListener('pointercancel', leave);
      window.addEventListener('scroll', invalidateBounds, { capture: true, passive: true });
      window.addEventListener('resize', invalidateBounds, { passive: true });
      if (typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(invalidateBounds);
        resizeObserver.observe(element);
      }
      schedule();
    };
    const move = (event: PointerEvent) => {
      if (!point || point.id !== event.pointerId || point.type !== event.pointerType) return;
      point.x = event.clientX;
      point.y = event.clientY;
      schedule();
    };
    const leave = (event: PointerEvent) => {
      if (point?.id === event.pointerId && point.type === event.pointerType) stop();
    };

    refreshConfigurationRef.current = () => {
      if (!point) return;
      configurationDirty = true;
      schedule();
    };
    // A resumed surface may still be under the mouse without a new enter.
    // Bootstrap once from actual input; normal leave/cancel still stops it.
    element.addEventListener('pointerenter', enter);
    element.addEventListener('pointermove', enter);
    return () => {
      refreshConfigurationRef.current = null;
      element.removeEventListener('pointerenter', enter);
      element.removeEventListener('pointermove', enter);
      stop();
    };
  }, [enabled, paused, ref]);

  useEffect(() => {
    refreshConfigurationRef.current?.();
  }, [revision]);
}
