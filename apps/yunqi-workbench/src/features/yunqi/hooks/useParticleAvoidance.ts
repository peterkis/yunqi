import { useEffect, useRef, type RefObject } from 'react';

interface ParticleAvoidanceOptions {
  enabled: boolean;
  paused: boolean;
  revision?: string;
}

interface ParticleTarget {
  track: HTMLElement;
  particle: HTMLElement;
}

function pixelValue(style: CSSStyleDeclaration, name: string): number {
  const token = style.getPropertyValue(name).trim();
  const value = Number(token.endsWith('px') ? token.slice(0, -2) : token);
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * The caller owns the twenty CSS drift tracks and their availability.
 * Measure tracks, then offset their children; do not transform the measured layer.
 * Only pointer input or a changed configuration schedules a frame.
 */
export function useParticleAvoidance(
  ref: RefObject<HTMLElement | null>,
  { enabled, paused, revision }: ParticleAvoidanceOptions,
): void {
  const refreshConfigurationRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled || paused) return;

    let targets: ParticleTarget[] = [];
    let point: { x: number; y: number; id: number; type: string } | null = null;
    let pendingFrame: number | null = null;
    let radius = 0;
    let maximumDistance = 0;
    let configurationDirty = false;

    const readConfiguration = () => {
      const style = getComputedStyle(element);
      radius = pixelValue(style, '--fusion-particle-repel-radius');
      maximumDistance = pixelValue(style, '--fusion-particle-repel-distance');
      configurationDirty = false;
    };
    const paint = () => {
      pendingFrame = null;
      const pointer = point;
      if (!pointer) return;
      if (configurationDirty) readConfiguration();
      // Read every drifting parent before writing any avoidance child.
      const rectangles = targets.map(({ track }) => track.getBoundingClientRect());
      rectangles.forEach((rectangle, index) => {
        const dx = rectangle.left + rectangle.width / 2 - pointer.x;
        const dy = rectangle.top + rectangle.height / 2 - pointer.y;
        const distance = Math.hypot(dx, dy);
        const strength = radius > 0
          ? maximumDistance * Math.max(0, 1 - distance / radius)
          : 0;
        const x = (distance === 0 ? 1 : dx / distance) * strength;
        const y = (distance === 0 ? 0 : dy / distance) * strength;
        targets[index].particle.style.setProperty('--particle-away-x', `${x}px`);
        targets[index].particle.style.setProperty('--particle-away-y', `${y}px`);
      });
    };
    const schedule = () => {
      if (point && pendingFrame === null) pendingFrame = requestAnimationFrame(paint);
    };
    const stop = () => {
      if (pendingFrame !== null) cancelAnimationFrame(pendingFrame);
      pendingFrame = null;
      point = null;
      configurationDirty = false;
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerleave', leave);
      element.removeEventListener('pointercancel', leave);
      for (const { particle } of targets) {
        particle.style.setProperty('--particle-away-x', '0px');
        particle.style.setProperty('--particle-away-y', '0px');
      }
      targets = [];
    };
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      element.removeEventListener('pointermove', enter);
      stop();
      readConfiguration();
      if (radius <= 0 || maximumDistance <= 0) return;
      targets = [...element.querySelectorAll<HTMLElement>('.fusion-particle-track')]
        .flatMap(track => {
          const particle = track.querySelector<HTMLElement>('.fusion-particle');
          return particle ? [{ track, particle }] : [];
        });
      if (targets.length === 0) return;
      point = { x: event.clientX, y: event.clientY, id: event.pointerId, type: event.pointerType };
      element.addEventListener('pointermove', move);
      element.addEventListener('pointerleave', leave);
      element.addEventListener('pointercancel', leave);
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
