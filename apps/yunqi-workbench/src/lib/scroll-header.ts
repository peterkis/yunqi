// Extend the same scrollport behind the brand bar on the first pixel of
// scroll. Read the complete navigation height, including optional subheaders.
export function attachScrollHeader(main: HTMLElement, navigation: HTMLElement) {
  const shell = main.parentElement!;
  function measure() {
    shell.style.setProperty('--panel-navigation-height', navigation.offsetHeight + 'px');
  }
  function onScroll() {
    shell.toggleAttribute('data-header-glass', main.scrollTop > 0);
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
