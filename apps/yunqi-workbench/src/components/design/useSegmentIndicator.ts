import { useLayoutEffect, useRef } from 'react';
import type { SpringSample } from '../../lib/in-flight-motion-probe';
import { useMotionSpringObserver, useMotionLevel } from '../../providers/MotionProvider';
import { createSegmentSpring } from './segment-spring';

const controlsSelector = ':scope > a, :scope > button';
const selectionSelector = ':scope > [aria-current="page"], :scope > [aria-checked="true"], :scope > [aria-pressed="true"]';

/** Cache layout on resize; stable selection changes only reuse that geometry.
 * Animation frames only paint the decoration,
 * leaving route activation, text, focus rings and hit targets in the DOM. */
export function useSegmentIndicator<Element extends HTMLElement = HTMLDivElement>(selection: string, enabled = true) {
  const trackRef = useRef<Element>(null);
  const update = useRef<((selection: string) => void) | undefined>(undefined);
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

    let measured = false;
    let previousSelection = selection;
    let observer: ResizeObserver | undefined;
    const observed = new Set<HTMLElement>();
    const controls = () => [...track.querySelectorAll<HTMLElement>(controlsSelector)]
      .map(control => ({ control, text: control.textContent }));
    let cachedControls: ReturnType<typeof controls> = [];
    const geometryByControl = new Map<HTMLElement, { left: number; width: number; top: number; height: number }>();
    let rail = { width: 0, insetLeft: 0, insetRight: 0 };

    const observeControls = (items: ReturnType<typeof controls>) => {
      if (!observer) return;
      const current = new Set(items.map(item => item.control));
      for (const control of observed) if (!current.has(control)) {
        observer.unobserve(control);
        observed.delete(control);
      }
      for (const control of current) if (!observed.has(control)) {
        observer.observe(control);
        observed.add(control);
      }
    };
    const cacheGeometry = (items = controls()) => {
      observeControls(items);
      const style = getComputedStyle(track);
      rail = { width: track.clientWidth, insetLeft: parseFloat(style.paddingLeft) || 0,
        insetRight: parseFloat(style.paddingRight) || 0 };
      geometryByControl.clear();
      for (const { control } of items) geometryByControl.set(control, {
        left: control.offsetLeft, width: control.offsetWidth, top: control.offsetTop, height: control.offsetHeight,
      });
      cachedControls = items;
      measured = true;
    };

    const measure = (allowMotion: boolean, force = false) => {
      const next = track.querySelector<HTMLElement>(selectionSelector);
      const { left, width, top, height } = (next && geometryByControl.get(next)) ??
        { left: 0, width: 0, top: 0, height: 0 };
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

    const resize = () => {
      cacheGeometry();
      measure(false);
    };
    // Initial RO geometry arrives during the browser's layout pass. Until then
    // the selected control paints its own background without a forced layout.
    update.current = currentSelection => {
      const items = controls();
      const selectionChanged = currentSelection !== previousSelection;
      previousSelection = currentSelection;
      if (!measured) { observeControls(items); return; }
      // RO reports sizes, not equal-size reorders. Rare structure/content
      // changes still measure synchronously; stable navigation reads no layout.
      const changed = items.length !== cachedControls.length || items.some((item, index) =>
        item.control !== cachedControls[index]?.control || item.text !== cachedControls[index]?.text);
      if (changed || (!observer && selectionChanged)) cacheGeometry(items);
      if (changed || selectionChanged || track.querySelector(selectionSelector) !== selected) measure(selectionChanged);
    };
    const controller = new AbortController();
    const { signal } = controller;
    observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : undefined;
    if (observer) {
      observer.observe(track);
      observeControls(controls());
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
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          if (!observer) cacheGeometry();
          measure(false, true);
        }
      }, { signal });
    }
    return () => {
      controller.abort();
      observer?.disconnect();
      probe?.cancel();
      spring.stop();
      update.current = undefined;
    };
  }, [enabled, level, observeSpring]);

  // Check identities/order/content on every commit so a same-value replacement
  // or reorder cannot reuse stale offsets. This check itself never reads layout.
  useLayoutEffect(() => { update.current?.(selection); });
  return trackRef;
}
