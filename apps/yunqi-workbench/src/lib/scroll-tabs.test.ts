import { afterEach, expect, it, vi } from 'vitest';
import { attachScrollTabs, restoreScrollTabs } from './scroll-tabs';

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
  resized();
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

it('restores a hidden reading row across drilldowns without treating restoration as upward scrolling', () => {
  document.body.innerHTML = '<div><div class="bar"><nav><a href="#tab">量表</a></nav></div><main></main></div>';
  const main = document.querySelector('main')!;
  const bar = document.querySelector<HTMLElement>('.bar')!;
  const shell = main.parentElement!;
  let resized!: () => void;
  let trackHeight = 38;
  const measureTrack = vi.fn(() => trackHeight);
  const measureBar = vi.fn(() => trackHeight + 12);
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized = callback; }
    observe() {} disconnect() {}
  });
  Object.defineProperty(bar.querySelector('nav')!, 'offsetHeight', { get: measureTrack });
  Object.defineProperty(bar, 'offsetHeight', { get: measureBar });
  const leave = attachScrollTabs(main, bar);
  resized();
  leave();
  measureTrack.mockClear(); measureBar.mockClear();
  // The destination may commit before ResizeObserver sees the remounted tabs.
  // Last known dimensions still restore the same uncovered reading surface.
  const detach = attachScrollTabs(main, bar);
  main.scrollTop = 455;
  restoreScrollTabs(main, 455, true);
  expect(shell).toHaveAttribute('data-tabs-hidden');
  expect(shell.style.getPropertyValue('--panel-tabs-height')).toBe('50px');
  expect(measureTrack).not.toHaveBeenCalled();
  expect(measureBar).not.toHaveBeenCalled();
  main.dispatchEvent(new Event('scroll'));
  expect(shell).toHaveAttribute('data-tabs-hidden');
  main.dispatchEvent(new WheelEvent('wheel', { deltaY: -1 }));
  main.scrollTop = 454;
  main.dispatchEvent(new Event('scroll'));
  expect(shell).not.toHaveAttribute('data-tabs-hidden');

  restoreScrollTabs(main, 454, true);
  bar.querySelector('a')!.focus();
  expect(shell).not.toHaveAttribute('data-tabs-hidden');
  main.scrollTop = 170;
  restoreScrollTabs(main, 170, true);
  expect(shell).toHaveAttribute('data-tabs-hidden');
  // A changed row or a scroll offset clamped by a taller viewport must never
  // retain a hidden bar inside the two-row protected zone.
  trackHeight = 90;
  resized();
  expect(shell).not.toHaveAttribute('data-tabs-hidden');
  restoreScrollTabs(main, 0, true);
  expect(shell).not.toHaveAttribute('data-tabs-hidden');
  detach();
});
