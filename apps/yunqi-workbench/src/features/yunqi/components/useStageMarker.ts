import { useEffect, useRef } from 'react';
import { useSessionVisible } from '../../../components/layout/SessionVisibility';

/** Draw on crossing the reading line. Keep the ink until the name leaves below the panel. */
export function useStageMarker(currentStepIndex: number) {
  const heading = useRef<HTMLHeadingElement>(null);
  const visible = useSessionVisible();
  // Ink belongs to the current stage across tab visits; observers only run while visible.
  useEffect(() => {
    const target = heading.current;
    return () => { if (target) delete target.dataset.marked; };
  }, [currentStepIndex]);

  useEffect(() => {
    const target = heading.current;
    const root = target?.closest('main');
    if (!target || !visible) return;
    if (!root || typeof IntersectionObserver === 'undefined') {
      target.dataset.marked = 'true';
      return;
    }
    const bounds = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && entry.boundingClientRect.height > 0 && entry.rootBounds && entry.boundingClientRect.top >= entry.rootBounds.bottom) {
        delete target.dataset.marked;
      }
    }, { root });
    bounds.observe(target);

    let entrance: IntersectionObserver | undefined;
    let height = -1;
    function observeReadingLine() {
      if (!root || !target) return;
      const coveredTop = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
      const readingHeight = root.clientHeight - coveredTop;
      if (height === readingHeight) return;
      height = readingHeight;
      entrance?.disconnect();
      // Percentage rootMargins are relative to width, even on the vertical axis.
      entrance = new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting && entry.boundingClientRect.height > 0) target.dataset.marked = 'true';
      }, { root, rootMargin: `0px 0px -${height * 0.2}px 0px` });
      entrance.observe(target);
    }
    observeReadingLine();
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(observeReadingLine);
    resize?.observe(root);
    const tabs = new MutationObserver(observeReadingLine);
    if (root.parentElement) tabs.observe(root.parentElement, { attributes: true, attributeFilter: ['data-tabs-hidden'] });
    return () => {
      bounds.disconnect();
      entrance?.disconnect();
      resize?.disconnect();
      tabs.disconnect();
    };
  }, [currentStepIndex, visible]);
  return heading;
}
