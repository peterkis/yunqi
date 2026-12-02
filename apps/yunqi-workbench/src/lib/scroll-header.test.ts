import { afterEach, expect, it, vi } from 'vitest';
import { attachScrollHeader } from './scroll-header';

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

it('measures both navigation rows, follows restored scroll and detaches on collapse', () => {
  document.body.innerHTML = '<section><nav></nav><main></main></section>';
  const main = document.querySelector('main')!;
  const navigation = document.querySelector('nav')!;
  const shell = main.parentElement!;
  let height = 50;
  let resized!: () => void;
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  Object.defineProperty(navigation, 'offsetHeight', { get: () => height });
  main.scrollTop = 100;
  const detach = attachScrollHeader(main, navigation);
  expect(observe).toHaveBeenCalledWith(navigation);
  expect(shell).toHaveAttribute('data-header-glass');
  expect(shell.style.getPropertyValue('--panel-navigation-height')).toBe('50px');
  height = 102;
  resized();
  expect(shell.style.getPropertyValue('--panel-navigation-height')).toBe('102px');
  main.scrollTop = 0;
  main.dispatchEvent(new Event('scroll'));
  expect(shell).not.toHaveAttribute('data-header-glass');
  detach();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(shell.style.getPropertyValue('--panel-navigation-height')).toBe('');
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
