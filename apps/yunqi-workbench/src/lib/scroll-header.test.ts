import { afterEach, expect, it, vi } from 'vitest';
import { attachScrollHeader, syncScrollHeader } from './scroll-header';

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

it('measures the navigation and scrollbar gutter, follows restored scroll and detaches on collapse', () => {
  document.body.innerHTML = '<section><nav></nav><main></main></section>';
  const main = document.querySelector('main')!;
  const navigation = document.querySelector('nav')!;
  const shell = main.parentElement!;
  let height = 50;
  let contentWidth = 400;
  let resized!: () => void;
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  Object.defineProperty(navigation, 'offsetHeight', { get: () => height });
  Object.defineProperties(main, {
    offsetWidth: { value: 400 },
    clientWidth: { get: () => contentWidth },
  });
  main.scrollTop = 100;
  const detach = attachScrollHeader(main, navigation);
  expect(observe).toHaveBeenCalledWith(navigation);
  expect(observe).toHaveBeenCalledWith(main);
  expect(shell).toHaveAttribute('data-header-glass');
  expect(shell.style.getPropertyValue('--panel-navigation-height')).toBe('50px');
  expect(shell.style.getPropertyValue('--panel-scrollbar-gutter')).toBe('');
  height = 102;
  contentWidth = 394;
  resized();
  expect(shell.style.getPropertyValue('--panel-navigation-height')).toBe('102px');
  expect(shell.style.getPropertyValue('--panel-scrollbar-gutter')).toBe('6px');
  main.scrollTop = 0;
  main.dispatchEvent(new Event('scroll'));
  expect(shell).not.toHaveAttribute('data-header-glass');
  detach();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(shell.style.getPropertyValue('--panel-navigation-height')).toBe('');
  expect(shell.style.getPropertyValue('--panel-scrollbar-gutter')).toBe('');
  main.scrollTop = 1;
  main.dispatchEvent(new Event('scroll'));
  expect(shell).not.toHaveAttribute('data-header-glass');
});

it('refreshes the glass header inset when the drilldown replaces the tabs without ResizeObserver', async () => {
  vi.stubGlobal('ResizeObserver', undefined);
  document.body.innerHTML = '<section><nav><a></a></nav><main></main></section>';
  const main = document.querySelector('main')!;
  const navigation = document.querySelector('nav')!;
  Object.defineProperty(navigation, 'offsetHeight', { get: () => navigation.querySelector('button') ? 62 : 48 });
  const detach = attachScrollHeader(main, navigation);
  navigation.replaceChildren(document.createElement('button'));
  await Promise.resolve();
  expect(main.parentElement!.style.getPropertyValue('--panel-navigation-height')).toBe('62px');
  detach();
});

it('hides the footer beyond three pixels and only restores it at the top', () => {
  document.body.innerHTML = '<section><nav></nav><main><div data-panel-scroll></div></main><footer class="panel-shell__footer"></footer></section>';
  const main = document.querySelector('main')!;
  const reading = main.querySelector<HTMLElement>('[data-panel-scroll]')!;
  const footer = document.querySelector('footer')!;
  const shell = main.parentElement!;
  const detach = attachScrollHeader(main, document.querySelector('nav')!);
  function scroll(scroller: HTMLElement, top: number) {
    scroller.scrollTop = top;
    scroller.dispatchEvent(new Event('scroll'));
  }
  scroll(main, 3);
  expect(footer).not.toHaveAttribute('inert');
  scroll(main, 4);
  expect(footer).toHaveAttribute('inert');
  expect(shell).toHaveAttribute('data-footer-scroll-transition');
  scroll(main, 2);
  expect(footer).toHaveAttribute('inert');
  scroll(main, 0);
  expect(footer).not.toHaveAttribute('inert');
  scroll(reading, 4);
  expect(footer).toHaveAttribute('inert');
  expect(shell).toHaveAttribute('data-footer-scroll-transition');
  scroll(reading, 0);
  expect(footer).not.toHaveAttribute('inert');
  detach();
});

it('settles the footer as part of programmatic restoration, even in the scroll threshold band', () => {
  document.body.innerHTML = '<section><nav></nav><main></main><footer class="panel-shell__footer"></footer></section>';
  const main = document.querySelector('main')!;
  const shell = main.parentElement!;
  const detach = attachScrollHeader(main, document.querySelector('nav')!);
  main.scrollTop = 4;
  main.dispatchEvent(new Event('scroll'));
  expect(shell).toHaveAttribute('data-footer-scroll-transition');

  syncScrollHeader(main, 2);
  expect(shell).toHaveAttribute('data-footer-hidden');
  expect(shell).not.toHaveAttribute('data-footer-scroll-transition');
  syncScrollHeader(main, 0);
  expect(shell).not.toHaveAttribute('data-footer-hidden');
  expect(shell).not.toHaveAttribute('data-footer-scroll-transition');
  syncScrollHeader(main, 2, { footerHidden: true });
  expect(shell).toHaveAttribute('data-footer-hidden');
  expect(shell).not.toHaveAttribute('data-footer-scroll-transition');
  syncScrollHeader(main, 2, { footerHidden: false });
  expect(shell).not.toHaveAttribute('data-footer-hidden');
  syncScrollHeader(main, 4, { footerHidden: false });
  expect(shell).toHaveAttribute('data-footer-hidden');
  syncScrollHeader(main, 0, { footerHidden: true });
  expect(shell).not.toHaveAttribute('data-footer-hidden');
  detach();
});

it('keeps the footer hidden when the panel reattaches with a restored nested reading position', () => {
  document.body.innerHTML = '<section><nav></nav><main><div data-panel-scroll></div></main><footer class="panel-shell__footer"></footer></section>';
  const main = document.querySelector('main')!;
  const navigation = document.querySelector('nav')!;
  const reading = main.querySelector<HTMLElement>('[data-panel-scroll]')!;
  const footer = document.querySelector('footer')!;
  const detach = attachScrollHeader(main, navigation);
  reading.scrollTop = 300;
  reading.dispatchEvent(new Event('scroll'));
  expect(footer).toHaveAttribute('inert');
  detach();

  const detachRestored = attachScrollHeader(main, navigation);
  expect(main.scrollTop).toBe(0);
  expect(reading.scrollTop).toBe(300);
  expect(main.parentElement).toHaveAttribute('data-footer-hidden');
  expect(main.parentElement).not.toHaveAttribute('data-footer-scroll-transition');
  expect(footer).toHaveAttribute('inert');
  expect(main.parentElement).not.toHaveAttribute('data-header-glass');
  expect(main).not.toHaveAttribute('data-back-to-top-clearance');
  detachRestored();
});

it('includes the visible reading position when the outer scrollport returns to the top', () => {
  document.body.innerHTML = '<section><nav></nav><main><div data-panel-scroll></div></main><footer class="panel-shell__footer"></footer></section>';
  const main = document.querySelector('main')!;
  const reading = main.querySelector<HTMLElement>('[data-panel-scroll]')!;
  const footer = document.querySelector('footer')!;
  const detach = attachScrollHeader(main, document.querySelector('nav')!);
  reading.scrollTop = 40;
  reading.dispatchEvent(new Event('scroll'));
  main.scrollTop = 20;
  main.dispatchEvent(new Event('scroll'));
  main.scrollTop = 0;
  main.dispatchEvent(new Event('scroll'));
  expect(footer).toHaveAttribute('inert');
  expect(main.parentElement).not.toHaveAttribute('data-header-glass');
  reading.scrollTop = 0;
  reading.dispatchEvent(new Event('scroll'));
  expect(footer).not.toHaveAttribute('inert');
  detach();
});

it('ignores preserved reading positions inside hidden retained views', () => {
  document.body.innerHTML = '<section><nav></nav><main><div data-panel-scroll></div><div hidden><div data-panel-scroll></div></div></main><footer class="panel-shell__footer"></footer></section>';
  const main = document.querySelector('main')!;
  const [reading, retained] = main.querySelectorAll<HTMLElement>('[data-panel-scroll]');
  const footer = document.querySelector('footer')!;
  retained!.scrollTop = 400;
  const detach = attachScrollHeader(main, document.querySelector('nav')!);
  expect(footer).not.toHaveAttribute('inert');
  retained!.dispatchEvent(new Event('scroll'));
  expect(footer).not.toHaveAttribute('inert');
  reading!.scrollTop = 40;
  reading!.dispatchEvent(new Event('scroll'));
  expect(footer).toHaveAttribute('inert');
  reading!.scrollTop = 0;
  reading!.dispatchEvent(new Event('scroll'));
  expect(footer).not.toHaveAttribute('inert');
  main.dispatchEvent(new Event('scroll'));
  expect(footer).not.toHaveAttribute('inert');
  detach();
});

it('tracks only presses in the native scrollbar gutter and clears the drag on interruption', () => {
  document.body.innerHTML = '<section><nav></nav><main><div data-panel-scroll></div></main></section>';
  const main = document.querySelector('main')!;
  const reading = main.querySelector<HTMLElement>('[data-panel-scroll]')!;
  vi.spyOn(reading, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 60, 300, 380));
  Object.defineProperties(reading, {
    clientWidth: { value: 290 },
    clientHeight: { value: 380 },
    scrollHeight: { value: 600 },
  });
  const detach = attachScrollHeader(main, document.querySelector('nav')!);
  function pointer(type: string, clientX: number, pointerId = 1) {
    reading.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX }), { pointerId, isPrimary: true }));
  }

  pointer('pointerdown', 305);
  expect(reading).not.toHaveAttribute('data-scrollbar-dragging');
  pointer('pointerdown', 315);
  expect(reading).toHaveAttribute('data-scrollbar-dragging');
  pointer('pointerup', 315, 2);
  expect(reading).toHaveAttribute('data-scrollbar-dragging');
  pointer('pointercancel', 315);
  expect(reading).not.toHaveAttribute('data-scrollbar-dragging');
  pointer('pointerdown', 315);
  window.dispatchEvent(new Event('blur'));
  expect(reading).not.toHaveAttribute('data-scrollbar-dragging');
  pointer('pointerdown', 315);
  detach();
  expect(reading).not.toHaveAttribute('data-scrollbar-dragging');
});
