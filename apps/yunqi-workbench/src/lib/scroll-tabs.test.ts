import { afterEach, expect, it, vi } from 'vitest';
import { attachScrollTabs } from './scroll-tabs';

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

it('tracks actual signed displacement across wheel bursts and remeasures the top zone', () => {
  document.body.innerHTML = '<div><div class="bar"><nav><a href="#tab">量表</a></nav></div><main><input></main></div>';
  const main = document.querySelector('main')!;
  const bar = document.querySelector<HTMLElement>('.bar')!;
  const track = bar.querySelector('nav')!;
  const shell = main.parentElement!;
  let height = 38;
  let resized!: () => void;
  const disconnected = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized = callback; }
    observe() {} disconnect = disconnected;
  });
  Object.defineProperty(track, 'offsetHeight', { get: () => height });
  Object.defineProperty(bar, 'offsetHeight', { get: () => height + 12 });
  const detach = attachScrollTabs(main, bar);
  const scroll = (y: number) => { main.scrollTop = y; main.dispatchEvent(new Event('scroll')); };
  const wheel = (init: WheelEventInit) => main.dispatchEvent(new WheelEvent('wheel', init));
  scroll(130);
  expect(shell).not.toHaveAttribute('data-tabs-hidden');
  wheel({ deltaY: 60, ctrlKey: true });
  scroll(140);
  expect(shell).not.toHaveAttribute('data-tabs-hidden');
  wheel({ deltaY: 5 });
  scroll(145);
  main.dispatchEvent(new Event('scrollend'));
  wheel({ deltaY: 2 });
  scroll(147);
  expect(shell).toHaveAttribute('data-tabs-hidden');
  bar.querySelector('a')!.focus();
  expect(shell).not.toHaveAttribute('data-tabs-hidden');
  main.dispatchEvent(new Event('touchstart'));
  main.querySelector('input')!.focus();
  scroll(157);
  expect(shell).toHaveAttribute('data-tabs-hidden');
  main.dispatchEvent(new Event('click'));
  scroll(155);
  expect(shell).not.toHaveAttribute('data-tabs-hidden');
  main.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  scroll(165);
  expect(shell).not.toHaveAttribute('data-tabs-hidden');
  main.dispatchEvent(new Event('pointerdown'));
  scroll(172);
  expect(shell).toHaveAttribute('data-tabs-hidden');
  height = 90;
  resized();
  expect(shell).not.toHaveAttribute('data-tabs-hidden');
  expect(shell.style.getPropertyValue('--panel-tabs-height')).toBe('102px');
  detach();
  expect(disconnected).toHaveBeenCalledOnce();
  expect(shell.style.getPropertyValue('--panel-tabs-height')).toBe('');
  scroll(400);
  expect(shell).not.toHaveAttribute('data-tabs-hidden');
});
