const FOOTER_HIDE_SCROLL_PX = 3;
export const BACK_TO_TOP_REVEAL_PX = 240;
export const PANEL_BEFORE_LEAVE_EVENT = 'yunqi-panel-before-leave';

interface ScrollFooterOptions {
  readonly animateFooter?: boolean;
  readonly footerHidden?: boolean;
}

export interface ReadingScrollPosition {
  readonly scrollTop: number;
  readonly footerHidden: boolean;
}

function syncScrollFooter(main: HTMLElement, scrollTop: number, { animateFooter = false, footerHidden }: ScrollFooterOptions) {
  const shell = main.parentElement;
  if (!shell) return;
  // A restored view needs its final scrollport even if a footer transition was in progress.
  if (!animateFooter) shell.removeAttribute('data-footer-scroll-transition');
  // The outer scrollport can stay at the top while a visible reader keeps its
  // position across collapse or navigation. Hidden retained readers do not count.
  for (const reader of main.querySelectorAll<HTMLElement>('[data-panel-scroll]')) {
    if (!reader.closest('[hidden]')) scrollTop = Math.max(scrollTop, reader.scrollTop);
  }
  const wasHidden = shell.hasAttribute('data-footer-hidden');
  const hidden = scrollTop > FOOTER_HIDE_SCROLL_PX || (scrollTop > 0 && (footerHidden ?? wasHidden));
  if (wasHidden === hidden) return;
  shell.toggleAttribute('data-footer-scroll-transition', animateFooter);
  shell.toggleAttribute('data-footer-hidden', hidden);
  shell.querySelector(':scope > .panel-shell__footer')?.toggleAttribute('inert', hidden);
}

// A restored position must select the glass layout before the browser captures
// the new scrollport. Its native scroll event can arrive one frame later.
export function syncScrollHeader(main: HTMLElement, scrollTop = main.scrollTop, options: ScrollFooterOptions = {}) {
  main.parentElement?.toggleAttribute('data-header-glass', scrollTop > 0);
  syncScrollFooter(main, scrollTop, options);
  // Apply the reading clearance before history assigns a saved scroll offset.
  main.toggleAttribute('data-back-to-top-clearance', scrollTop > BACK_TO_TOP_REVEAL_PX);
}

export function restoreReadingScroll(main: HTMLElement, reader: HTMLElement, position: ReadingScrollPosition) {
  // Apply the footer and return-button clearance before the browser clamps the saved offset.
  reader.toggleAttribute('data-back-to-top-clearance', position.scrollTop > BACK_TO_TOP_REVEAL_PX);
  syncScrollFooter(main, Math.max(main.scrollTop, position.scrollTop), position);
  reader.scrollTop = position.scrollTop;
  reader.toggleAttribute('data-back-to-top-clearance', reader.scrollTop > BACK_TO_TOP_REVEAL_PX);
  syncScrollHeader(main, main.scrollTop, position);
}

// Extend the same scrollport behind the brand bar on the first pixel of
// scroll. Read the complete navigation height, including optional subheaders.
export function attachScrollHeader(main: HTMLElement, navigation: HTMLElement) {
  const shell = main.parentElement!;
  let pressedScrollbar: { target: HTMLElement; pointerId: number } | undefined;
  function clearScrollbar() {
    pressedScrollbar?.target.removeAttribute('data-scrollbar-dragging');
    pressedScrollbar = undefined;
  }
  function pressScrollbar(event: PointerEvent) {
    const scroller = event.target;
    if (!event.isPrimary || event.button !== 0 || !(scroller instanceof HTMLElement) ||
        (scroller !== main && !scroller.matches('[data-panel-scroll]')) || scroller.scrollHeight <= scroller.clientHeight) return;
    const { left, right } = scroller.getBoundingClientRect();
    const trackStart = left + scroller.clientLeft + scroller.clientWidth;
    const trackEnd = right - (Number.parseFloat(getComputedStyle(scroller).borderRightWidth) || 0);
    if (event.clientX < trackStart || event.clientX >= trackEnd) return;
    clearScrollbar();
    pressedScrollbar = { target: scroller, pointerId: event.pointerId };
    scroller.setAttribute('data-scrollbar-dragging', '');
  }
  function releaseScrollbar(event: PointerEvent) {
    if (event.pointerId === pressedScrollbar?.pointerId) clearScrollbar();
  }
  function measure() {
    const navigationHeight = navigation.offsetHeight + 'px';
    const gutter = main.offsetWidth - main.clientWidth;
    const scrollbarGutter = gutter > 0 ? gutter + 'px' : '';
    if (shell.style.getPropertyValue('--panel-navigation-height') !== navigationHeight) {
      shell.style.setProperty('--panel-navigation-height', navigationHeight);
    }
    if (shell.style.getPropertyValue('--panel-scrollbar-gutter') !== scrollbarGutter) {
      shell.style.setProperty('--panel-scrollbar-gutter', scrollbarGutter);
    }
  }
  function onScroll(event: Event) {
    const scroller = event.target;
    if (scroller === main) syncScrollHeader(main, main.scrollTop, { animateFooter: true });
    else if (scroller instanceof HTMLElement && scroller.matches('[data-panel-scroll]') && !scroller.closest('[hidden]')) {
      syncScrollFooter(main, Math.max(main.scrollTop, scroller.scrollTop), { animateFooter: true });
    }
  }
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
  // On older engines a change of navigation rows still changes the glass inset.
  const rows = !resize && typeof MutationObserver === 'function' ? new MutationObserver(measure) : undefined;
  if (resize) {
    resize.observe(navigation);
    resize.observe(main);
  } else {
    rows?.observe(navigation, { childList: true, subtree: true, characterData: true });
    window.addEventListener('resize', measure);
  }
  measure();
  syncScrollHeader(main);
  main.addEventListener('scroll', onScroll, { capture: true, passive: true });
  main.addEventListener('pointerdown', pressScrollbar, { capture: true, passive: true });
  document.addEventListener('pointerup', releaseScrollbar, true);
  document.addEventListener('pointercancel', releaseScrollbar, true);
  window.addEventListener('blur', clearScrollbar);
  return () => {
    resize?.disconnect();
    rows?.disconnect();
    if (!resize) window.removeEventListener('resize', measure);
    main.removeEventListener('scroll', onScroll, true);
    main.removeEventListener('pointerdown', pressScrollbar, true);
    document.removeEventListener('pointerup', releaseScrollbar, true);
    document.removeEventListener('pointercancel', releaseScrollbar, true);
    window.removeEventListener('blur', clearScrollbar);
    clearScrollbar();
    shell.removeAttribute('data-header-glass');
    shell.removeAttribute('data-footer-scroll-transition');
    shell.style.removeProperty('--panel-navigation-height');
    shell.style.removeProperty('--panel-scrollbar-gutter');
  };
}
