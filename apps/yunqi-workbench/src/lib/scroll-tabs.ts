// Observe the scrollport's actual position. Wheel delta units, touch momentum
// and the app's eased wheel movement all produce the same distance in CSS px.
export function attachScrollTabs(main: HTMLElement, tabs: HTMLElement) {
  const shell = main.parentElement!;
  const track = tabs.querySelector('nav')!;
  const listeners = new AbortController();
  const listen = { passive: true, signal: listeners.signal };
  let previous = main.scrollTop;
  let start = previous;
  let readingScroll = false;
  let protectedTop = 2 * track.offsetHeight;

  function reveal() {
    shell.removeAttribute('data-tabs-hidden');
    start = main.scrollTop;
  }
  function measure() {
    protectedTop = 2 * track.offsetHeight;
    shell.style.setProperty('--panel-tabs-height', tabs.offsetHeight + 'px');
    if (main.scrollTop <= protectedTop) {
      reveal();
      shell.removeAttribute('data-tabs-overlay');
    }
  }
  function trackScroll() {
    const y = Math.max(0, main.scrollTop);
    if (y <= protectedTop) {
      reveal();
      shell.removeAttribute('data-tabs-overlay');
    } else if (y < previous) {
      reveal();
    } else if (!readingScroll || tabs.querySelector(':focus-visible')) {
      start = y;
    } else if (y - start > 6) {
      shell.toggleAttribute('data-tabs-overlay', true);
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
  tabs.addEventListener('focusin', reveal, listen);
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
  resize?.observe(tabs);
  measure();

  return () => {
    listeners.abort();
    resize?.disconnect();
    shell.removeAttribute('data-tabs-overlay');
    shell.removeAttribute('data-tabs-hidden');
    shell.style.removeProperty('--panel-tabs-height');
  };
}
