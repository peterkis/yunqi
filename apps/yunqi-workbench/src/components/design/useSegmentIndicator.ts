import { useLayoutEffect, useRef } from 'react';
import type { SpringSample } from '../../lib/in-flight-motion-probe';
import { useMotionSpringObserver, useMotionLevel } from '../../providers/MotionProvider';
import { createSegmentSpring } from './segment-spring';

const selectionSelector = ':scope > [aria-current="page"], :scope > [aria-checked="true"], :scope > [aria-pressed="true"]';

/** Measure on selection or resize. Animation frames only paint the decoration,
 * leaving route activation, text, focus rings and hit targets in the DOM. */
export function useSegmentIndicator<Element extends HTMLElement = HTMLDivElement>(selection: string, enabled = true) {
  const trackRef = useRef<Element>(null);
  const update = useRef<(() => void) | undefined>(undefined);
  const level = useMotionLevel();
  const observeSpring = useMotionSpringObserver();

  useLayoutEffect(() => {
    const track = trackRef.current;
    const indicator = track?.querySelector<HTMLElement>(':scope > .motion-segment-indicator');
    if (!track || !indicator || !enabled) return;
    let probe: SpringSample | undefined;
    let sliding = false;
    const spring = createSegmentSpring(track, indicator, frameTime => {
      sliding = false;
      probe?.settled(frameTime);
      probe = undefined;
    });
    const full = level === 'full' && typeof requestAnimationFrame === 'function' && typeof cancelAnimationFrame === 'function';
    let selected: HTMLElement | null = null;
    let previousGeometry = '';

    const measure = (allowMotion: boolean, force = false) => {
      const next = track.querySelector<HTMLElement>(selectionSelector);
      const left = next?.offsetLeft ?? 0;
      const width = next?.offsetWidth ?? 0;
      const top = next?.offsetTop ?? 0;
      const height = next?.offsetHeight ?? 0;
      const style = getComputedStyle(track);
      const rail = { width: track.clientWidth, insetLeft: parseFloat(style.paddingLeft) || 0,
        insetRight: parseFloat(style.paddingRight) || 0 };
      const geometry = [left, width, top, height, rail.width, rail.insetLeft, rail.insetRight].join(',');
      if (!force && next === selected && previousGeometry === geometry) return;
      const ready = next !== null && width > 0 && height > 0 && rail.width > 0;
      // A layout change can move the active tab between frames (e.g. when a
      // scrollbar disappears). Retarget the moving edges with their momentum.
      // A resize alone, including one during a press, never starts a slide.
      const shouldSlide = next === selected ? sliding : allowMotion && selected !== null;
      const animate = ready && full && !force && !document.hidden && !next.matches(':disabled') &&
        track.dataset.indicatorReady === 'true' && shouldSlide;
      sliding = animate;
      selected = next;
      previousGeometry = geometry;
      track.dataset.indicatorReady = String(ready);
      track.style.setProperty('--segment-left', left + 'px');
      track.style.setProperty('--segment-width', width + 'px');
      track.style.setProperty('--segment-top', top + 'px');
      track.style.setProperty('--segment-indicator-height', height + 'px');
      if (animate) probe ??= observeSpring?.();
      else {
        probe?.cancel();
        probe = undefined;
      }
      spring.target(left, width, animate, rail);
    };

    let measured = false;
    const resize = () => {
      measured = true;
      measure(false);
    };
    // A fresh track gets its first geometry in the browser's layout pass.
    // Until then the selected control paints its own background. Returning to
    // a tab therefore never forces the incoming page's layout just to size a pill.
    update.current = () => {
      if (measured && track.querySelector(selectionSelector) !== selected) measure(true);
    };
    const controller = new AbortController();
    const { signal } = controller;
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : undefined;
    if (observer) {
      observer.observe(track);
      for (const control of track.querySelectorAll(':scope > a, :scope > button')) observer.observe(control);
    } else {
      resize();
      window.addEventListener('resize', resize, { signal });
    }

    if (full) {
      const segment = (target: EventTarget | null) => target instanceof HTMLElement && target.closest<HTMLElement>('a, button');
      const release = () => spring.press(false);
      track.addEventListener('pointerdown', event => {
        const control = segment(event.target);
        if (event.button === 0 && control && control.parentElement === track && !control.matches(':disabled')) spring.press(true);
      }, { signal });
      track.addEventListener('pointerup', release, { signal });
      track.addEventListener('pointercancel', release, { signal });
      track.addEventListener('pointerout', event => {
        if (segment(event.target) !== segment(event.relatedTarget)) release();
      }, { signal });
      track.addEventListener('keydown', event => {
        const control = segment(event.target);
        if (!event.repeat && control && (event.key === 'Enter' || (event.key === ' ' && control.tagName === 'BUTTON'))) spring.press(true);
      }, { signal });
      track.addEventListener('keyup', release, { signal });
      track.addEventListener('focusout', release, { signal });
      window.addEventListener('blur', release, { signal });
      document.addEventListener('visibilitychange', () => { if (document.hidden) measure(false, true); }, { signal });
    }
    return () => {
      controller.abort();
      observer?.disconnect();
      probe?.cancel();
      spring.stop();
      update.current = undefined;
    };
  }, [enabled, level, observeSpring]);

  useLayoutEffect(() => { update.current?.(); }, [selection]);
  return trackRef;
}
