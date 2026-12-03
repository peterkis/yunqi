// A restored position must select the glass layout before the browser captures
// the new scrollport. Its native scroll event can arrive one frame later.
export function syncScrollHeader(main: HTMLElement, scrollTop = main.scrollTop) {
  main.parentElement?.toggleAttribute('data-header-glass', scrollTop > 0);
}

// Extend the same scrollport behind the brand bar on the first pixel of
// scroll. Read the complete navigation height, including optional subheaders.
export function attachScrollHeader(main: HTMLElement, navigation: HTMLElement) {
  const shell = main.parentElement!;
  function measure() {
    shell.style.setProperty('--panel-navigation-height', navigation.offsetHeight + 'px');
    const gutter = main.offsetWidth - main.clientWidth;
    shell.style.setProperty('--panel-scrollbar-gutter', gutter > 0 ? gutter + 'px' : '');
  }
  function onScroll() {
    syncScrollHeader(main);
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
  onScroll();
  main.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    resize?.disconnect();
    rows?.disconnect();
    if (!resize) window.removeEventListener('resize', measure);
    main.removeEventListener('scroll', onScroll);
    shell.removeAttribute('data-header-glass');
    shell.style.removeProperty('--panel-navigation-height');
    shell.style.removeProperty('--panel-scrollbar-gutter');
  };
}
