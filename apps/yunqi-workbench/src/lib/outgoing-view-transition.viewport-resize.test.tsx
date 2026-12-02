import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as visuals from './outgoing-visual';
import { startOutgoingViewTransition, type OutgoingViewTransition } from './outgoing-view-transition';
import { observeTransitionPlayback } from './in-flight-motion-probe';
import { MotionProvider, useMotion, useMotionInFlightObserver, type MotionContextValue } from '../providers/MotionProvider';
import { ThemeProvider, useTheme } from '../providers/ThemeProvider';

function running() {
  let finish!: () => void; let reject!: (reason: unknown) => void;
  const finished = new Promise<void>((yes, no) => { finish = yes; reject = no; });
  const cancel = vi.fn(() => reject(new Error('cancelled')));
  return { finished, cancel, finish } as unknown as Animation & { finish(): void; cancel: ReturnType<typeof vi.fn> };
}

const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
const frames = new Map<number, FrameRequestCallback>();
const pictures: { host: HTMLElement; motion: ReturnType<typeof running> }[] = [];
let nextFrame = 0;
let motion: MotionContextValue;
let navigation: OutgoingViewTransition | undefined;

function Controls() {
  motion = useMotion();
  const observe = useMotionInFlightObserver();
  const { toggleTheme } = useTheme();
  return <>
    <button onClick={toggleTheme}>切换主题</button>
    <button onClick={() => {
      const probe = observe?.();
      navigation = startOutgoingViewTransition(() => {}, { scope: 'navigation' });
      observeTransitionPlayback(navigation, probe);
    }}>进入下一页</button>
    <main className="panel-shell__content">可见的新页正文</main>
  </>;
}

function frame(timestamp: number) {
  act(() => {
    const callbacks = [...frames.values()]; frames.clear();
    for (const callback of callbacks) callback(timestamp);
  });
}

async function resizeWindow() {
  // Browser resize is delivered to Window, not a bubbling document event.
  await act(async () => { window.dispatchEvent(new Event('resize', { bubbles: false })); });
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  localStorage.setItem('yunqi-motion', 'auto');
  sessionStorage.setItem('yunqi-motion-frame-rate', 'full');
  frames.clear(); pictures.length = 0; nextFrame = 0; navigation = undefined;
  vi.stubGlobal('CSS', { supports: () => true });
  vi.stubGlobal('matchMedia', undefined);
  vi.stubGlobal('PerformanceObserver', undefined);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback); return nextFrame;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: vi.fn() });
  vi.spyOn(visuals, 'createOutgoingVisual').mockImplementation(scope => {
    const host = document.createElement('div'); host.dataset.motionOutgoing = scope;
    const picture = document.createElement('div'); host.append(picture);
    const animation = running();
    Object.defineProperty(picture, 'getAnimations', { value: () => [animation] });
    pictures.push({ host, motion: animation });
    return { host, picture, mount: () => document.body.append(host), constrainReadingViewport: () => {} };
  });
  render(<MotionProvider><ThemeProvider><Controls /></ThemeProvider></MotionProvider>);
  Object.defineProperty(screen.getByRole('main'), 'getAnimations', { configurable: true, value: () => [] });
});

afterEach(async () => {
  navigation?.skipTransition(); navigation = undefined;
  cleanup(); await Promise.resolve();
  for (const { host } of pictures) host.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  localStorage.clear(); sessionStorage.clear(); frames.clear();
  delete document.documentElement.dataset.viewTransition;
  delete document.documentElement.dataset.themeReveal;
  delete document.documentElement.dataset.motionPhase;
  if (originalTransition) Object.defineProperty(document, 'startViewTransition', originalTransition);
  else Reflect.deleteProperty(document, 'startViewTransition');
});

describe('viewport resize invalidates captured layout', () => {
  it('releases the theme picture and closes its visible sample when the actual Window resizes', async () => {
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '切换主题' })));
    for (const timestamp of [0, 16, 32, 48, 64]) frame(timestamp);
    const old = pictures[0];
    expect(old.host.isConnected).toBe(true);
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBeNull();

    await resizeWindow();

    expect(old.motion.cancel).toHaveBeenCalledOnce();
    expect(old.host.isConnected, 'An old theme viewport must not survive new window dimensions').toBe(false);
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBe('full');
    // Slow work after the old viewport is gone cannot alter that completed sample.
    for (const timestamp of [128, 192, 256, 320]) frame(timestamp);
    expect(motion.level).toBe('full');
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBe('full');
    expect(frames.size).toBe(0);

    await resizeWindow();
    expect(old.motion.cancel, 'Completion removes the Window resize listener').toHaveBeenCalledOnce();
  });

  it('dismisses only the navigation picture while the visible live entrance continues sampling until completion', async () => {
    class LiveAnimation { animationName = 'motion-view-in'; }
    vi.stubGlobal('CSSAnimation', LiveAnimation);
    const incoming = running();
    const live = Object.assign(new LiveAnimation(), incoming);
    Object.defineProperty(screen.getByRole('main'), 'getAnimations', { value: () => [live] });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '进入下一页' })));
    for (const timestamp of [0, 16, 32]) frame(timestamp);
    const old = pictures[0];

    await resizeWindow();

    expect(old.host.style.opacity, 'The old fixed-size picture must stop painting immediately').toBe('0');
    expect(old.motion.cancel).toHaveBeenCalledOnce();
    expect(incoming.cancel).not.toHaveBeenCalled();
    expect(document.documentElement).toHaveAttribute('data-motion-phase', 'playing');
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBeNull();
    let finished = false;
    void navigation!.finished.then(() => { finished = true; });
    for (const timestamp of [96, 160, 224, 288]) frame(timestamp);
    await act(async () => {});
    expect(finished).toBe(false);
    expect(motion.level).toBe('full');
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBeNull();

    await act(async () => incoming.finish());

    expect(finished).toBe(true);
    expect(old.host.isConnected).toBe(false);
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
    expect(motion.level).toBe('reduced');
    expect(motion.reason).toBe('frame-in-flight');
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBe('frame-in-flight');
    expect(frames.size).toBe(0);
    await resizeWindow();
    expect(old.motion.cancel).toHaveBeenCalledOnce();
    expect(incoming.cancel).not.toHaveBeenCalled();
  });
});
