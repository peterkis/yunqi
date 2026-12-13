import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import * as motion from '../../providers/MotionProvider';
import { BackToTop } from './BackToTop';

function Panel({ visit }: { visit: string }) {
  const contentRef = useRef<HTMLElement>(null);
  return <section>
    <main ref={contentRef} tabIndex={0}>
      <div hidden={visit !== 'reading'}><div data-panel-scroll="" tabIndex={0} /></div>
      <div inert={visit !== 'other'}><div data-panel-scroll="" tabIndex={0} /></div>
    </main>
    <BackToTop contentRef={contentRef} visitKey={visit} />
  </section>;
}

function frames() {
  const callbacks = new Map<number, FrameRequestCallback>();
  let seq = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callbacks.set(++seq, callback);
    return seq;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
  return (afterMs = 0) => {
    for (const [id, callback] of [...callbacks]) {
      if (callbacks.delete(id)) callback(performance.now() + afterMs);
    }
  };
}

function mount(visit = 'initial') {
  const view = render(<Panel visit={visit} />);
  const main = view.container.querySelector('main')!;
  const anchor = view.container.querySelector<HTMLElement>('.panel-back-to-top')!;
  const readers = main.querySelectorAll<HTMLElement>('[data-panel-scroll]');
  const height = vi.fn(() => 840);
  Object.defineProperty(main.parentElement, 'offsetHeight', { get: height });
  Object.defineProperties(main, {
    offsetTop: { value: 80 }, offsetHeight: { value: 700 },
    scrollHeight: { value: 1700 }, clientHeight: { value: 700 },
  });
  return { main, anchor, readers, height, button: anchor.querySelector('button')!,
    navigate: (next: string) => view.rerender(<Panel visit={next} />), unmount: view.unmount };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('measures the dock on reveal and resize only, sharing one observer across history visits', () => {
  const tick = frames();
  const resize: (() => void)[] = [];
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize.push(callback); }
    observe() {}
    unobserve() {}
    disconnect = disconnect;
  });
  const { main, anchor, height, navigate, unmount } = mount();
  tick();
  main.scrollTop = 240;
  fireEvent.scroll(main);
  resize[0]();
  tick();
  navigate('next');
  tick();
  expect(resize).toHaveLength(1);
  expect(disconnect).not.toHaveBeenCalled();
  expect(height).not.toHaveBeenCalled();
  expect(anchor).toHaveAttribute('inert');
  main.scrollTop = 500;
  fireEvent.scroll(main);
  tick();
  expect(anchor).toHaveAttribute('data-visible');
  expect(anchor.style.getPropertyValue('--water-offset')).toBe('47.0%');
  expect(anchor.style.getPropertyValue('--panel-content-bottom-space')).toBe('60px');
  const write = vi.spyOn(anchor.style, 'setProperty');
  fireEvent.scroll(main);
  tick();
  expect(write).not.toHaveBeenCalled();
  expect(height).toHaveBeenCalledOnce();
  height.mockReturnValue(870);
  resize[0]();
  tick();
  expect(anchor.style.getPropertyValue('--panel-content-bottom-space')).toBe('90px');
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});

it('releases the old reader, never targets a hidden one and moves focus off a disappearing button', async () => {
  const tick = frames();
  const { main, anchor, button, readers: [first, second], navigate } = mount('reading');
  first.scrollTop = 560;
  second.scrollTop = 720;
  tick();
  expect(first).toHaveAttribute('data-back-to-top-clearance');
  button.focus();
  navigate('other');
  expect(main).toHaveFocus();
  expect(anchor).toHaveAttribute('data-visit-reset');
  expect(anchor).toHaveAttribute('inert');
  expect(first).not.toHaveAttribute('data-back-to-top-clearance');
  tick();
  expect(second).toHaveAttribute('data-back-to-top-clearance');
  expect(anchor).not.toHaveAttribute('data-visit-reset');
  fireEvent.click(button);
  expect(second).toHaveFocus();
  expect(second.scrollTop).toBe(0);
  expect(first.scrollTop).toBe(560);
  tick();
  expect(anchor).not.toHaveAttribute('data-visible');
  expect(anchor).not.toHaveAttribute('data-visit-reset');
  await act(async () => { first.parentElement!.hidden = false; });
  tick();
  expect(first).toHaveAttribute('data-back-to-top-clearance');
  button.focus();
  first.scrollTop = 140;
  fireEvent.scroll(first);
  tick();
  expect(first).toHaveFocus();
});

it('stops a main scroll on wheel, touch or a new key before it can overwrite the restored position', () => {
  vi.spyOn(motion, 'useMotionLevel').mockReturnValue('full');
  const tick = frames();
  const { main, anchor, button, navigate } = mount();
  main.scrollTop = 900;
  tick();
  for (const interrupt of [() => fireEvent.wheel(main), () => fireEvent.touchStart(main), () => navigate('replaced')]) {
    fireEvent.click(button);
    expect(anchor).toHaveAttribute('data-returning');
    tick(70);
    expect(main.scrollTop).toBeLessThan(900);
    expect(main.scrollTop).toBeGreaterThan(0);
    interrupt();
    expect(anchor).not.toHaveAttribute('data-returning');
    main.scrollTop = 900;
    tick(900);
    expect(main.scrollTop).toBe(900);
  }
  fireEvent.click(button);
  tick(900);
  expect(main.scrollTop).toBe(0);
  expect(anchor).not.toHaveAttribute('data-returning');
});

it('keeps instant return and window resize on engines without animation frames or observers', () => {
  for (const name of ['requestAnimationFrame', 'ResizeObserver', 'MutationObserver']) vi.stubGlobal(name, undefined);
  const { main, anchor, button, height, navigate } = mount();
  main.scrollTop = 250;
  fireEvent.scroll(main);
  height.mockReturnValue(920);
  act(() => { window.dispatchEvent(new Event('resize')); });
  expect(anchor.style.getPropertyValue('--panel-content-bottom-space')).toBe('140px');
  navigate('replaced');
  fireEvent.click(button);
  expect(main.scrollTop).toBe(0);
  expect(main).toHaveFocus();
  expect(anchor).toHaveAttribute('inert');
});
