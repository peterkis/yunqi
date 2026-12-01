// A restored position must select the glass layout before the browser captures
// the new scrollport. Its native scroll event can arrive one frame later.
export function syncScrollHeader(main: HTMLElement) {
  main.parentElement?.toggleAttribute('data-header-glass', main.scrollTop > 0);
}

// Extend the same scrollport behind the brand bar on the first pixel of
// scroll. Read the complete navigation height, including optional subheaders.
export function attachScrollHeader(main: HTMLElement, navigation: HTMLElement) {
  const shell = main.parentElement!;
  function measure() {
    shell.style.setProperty('--panel-navigation-height', navigation.offsetHeight + 'px');
  }
  function onScroll() {
    syncScrollHeader(main);
  }
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
  resize?.observe(navigation);
  measure();
  onScroll();
  main.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    resize?.disconnect();
    main.removeEventListener('scroll', onScroll);
    shell.removeAttribute('data-header-glass');
    shell.style.removeProperty('--panel-navigation-height');
  };
}
