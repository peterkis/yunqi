interface TabMeasurements { readonly protectedTop: number; readonly height: number }

// The navigation row can temporarily unmount on a drilldown. Reuse its last
// measured size during restoration; ResizeObserver reconciles a resized row
// before paint without a synchronous layout read in the route commit.
const measurements = new WeakMap<HTMLElement, TabMeasurements>();
const restorers = new WeakMap<HTMLElement, (scrollTop: number, hidden: boolean) => void>();

export function restoreScrollTabs(main: HTMLElement, scrollTop: number, hidden: boolean) {
  restorers.get(main)?.(scrollTop, hidden);
}

// Observe the scrollport's actual position. Wheel delta units, touch momentum
// and the app's eased wheel movement all produce the same distance in CSS px.
export function attachScrollTabs(main: HTMLElement, tabs: HTMLElement) {
  const shell = main.parentElement!;
  const track = tabs.querySelector('nav')!;
  const listeners = new AbortController();
  const listen = { passive: true, signal: listeners.signal };
  let previous = 0;
  let start = 0;
  let readingScroll = false;
  const cached = measurements.get(main);
  let protectedTop = cached?.protectedTop ?? Infinity;
  let positionKnown = false;
  if (cached) shell.style.setProperty('--panel-tabs-height', cached.height + 'px');

  function restore(y: number, hidden: boolean) {
    previous = start = Math.max(0, y);
    positionKnown = true;
    readingScroll = false;
    shell.toggleAttribute('data-tabs-hidden', hidden && y > protectedTop);
  }
  restorers.set(main, restore);

  function reveal(y: number) {
    shell.removeAttribute('data-tabs-hidden');
    start = y;
  }
  function measure() {
    const y = main.scrollTop;
    if (!positionKnown) { previous = start = y; positionKnown = true; }
    protectedTop = 2 * track.offsetHeight;
    const height = tabs.offsetHeight;
    measurements.set(main, { protectedTop, height });
    shell.style.setProperty('--panel-tabs-height', height + 'px');
    if (y <= protectedTop) reveal(y);
  }
  function trackScroll() {
    const y = Math.max(0, main.scrollTop);
    if (y <= protectedTop) {
      reveal(y);
    } else if (y < previous) {
      reveal(y);
    } else if (!readingScroll || tabs.querySelector(':focus-visible')) {
      start = y;
    } else if (y - start > 6) {
      shell.toggleAttribute('data-tabs-hidden', true);
    }
    previous = y;
  }

  // Route restoration and disclosure-follow also scroll this element. Only a
  // reading gesture starts a hide; focus, clicks and scroll completion end it.
  function stop() { readingScroll = false; }
  main.addEventListener('wheel', event => {
    readingScroll = !event.ctrlKey && !event.metaKey && !event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX);
  }, listen);
  main.addEventListener('pointerdown', event => {
    readingScroll = event.pointerType === 'touch' || event.target === main;
  }, listen);
  main.addEventListener('touchstart', () => { readingScroll = true; }, listen);
  main.addEventListener('keydown', event => {
    const target = event.target;
    readingScroll = ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'End', 'Home', ' '].includes(event.key)
      && !(target instanceof Element && target.closest('input, select, textarea, button, summary, [contenteditable="true"]'));
  }, listen);
  main.addEventListener('click', stop, listen);
  main.addEventListener('scroll', trackScroll, listen);
  main.addEventListener('scrollend', stop, listen);
  tabs.addEventListener('focusin', () => reveal(main.scrollTop), listen);
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
  if (resize) resize.observe(tabs);
  else measure();

  return () => {
    listeners.abort();
    resize?.disconnect();
    if (restorers.get(main) === restore) restorers.delete(main);
    shell.removeAttribute('data-tabs-hidden');
    shell.style.removeProperty('--panel-tabs-height');
  };
}
