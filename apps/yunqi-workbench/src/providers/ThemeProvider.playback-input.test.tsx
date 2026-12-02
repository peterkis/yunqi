import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as visuals from '../lib/outgoing-visual';
import { MotionProvider, useMotion, type MotionContextValue } from './MotionProvider';
import { ThemeProvider, useTheme } from './ThemeProvider';

const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
const frames = new Map<number, FrameRequestCallback>();
const pictures: { host: HTMLElement; picture: HTMLElement; finish: () => void; cancel: ReturnType<typeof vi.fn> }[] = [];
let nextFrame = 0;
let motion: MotionContextValue;

function Controls() {
  const { toggleTheme } = useTheme();
  motion = useMotion();
  return <><button onClick={toggleTheme}>切换主题</button><main className="panel-shell__content"><input aria-label="实时编辑" /></main></>;
}
function frame(timestamp: number) {
  act(() => {
    const callbacks = [...frames.values()]; frames.clear();
    for (const callback of callbacks) callback(timestamp);
  });
}
async function toggle() { await act(async () => fireEvent.click(screen.getByRole('button', { name: '切换主题' }))); }
function expectFull() { expect(motion.level).toBe('full'); expect(motion.reason).toBe('default'); }

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  localStorage.setItem('yunqi-motion', 'auto');
  sessionStorage.setItem('yunqi-motion-frame-rate', 'full');
  frames.clear(); pictures.length = 0; nextFrame = 0;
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
    let finish!: () => void; let reject!: (reason: unknown) => void;
    const finished = new Promise<void>((yes, no) => { finish = yes; reject = no; });
    const cancel = vi.fn(() => reject(new Error('cancelled')));
    Object.defineProperty(picture, 'getAnimations', { value: () => [{ finished, cancel }] });
    pictures.push({ host, picture, finish, cancel });
    return { host, picture, mount: () => document.body.append(host), constrainReadingViewport: () => {} };
  });
  render(<MotionProvider><ThemeProvider><Controls /></ThemeProvider></MotionProvider>);
});

afterEach(async () => {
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

describe('theme sampling follows visible playback', () => {
  it.each(['wheel', 'touchmove', 'scroll', 'input', 'focusin', 'click'])('ignores slow invisible tail frames after %s reveals the live page', async event => {
    await toggle();
    for (const time of [0, 16, 32, 48, 64]) frame(time);
    const field = screen.getByRole('textbox', { name: '实时编辑' });
    const target = event === 'scroll' ? field.parentElement! : field;
    if (event === 'scroll') target.scrollTop = 189;
    await act(async () => fireEvent(target, new Event(event, { bubbles: event !== 'scroll' })));
    // The slow work begins after input has removed the decorative old paint.
    // It must not be charged to an animation that no longer renders.
    for (const time of [128, 192, 256, 320, 384, 448]) frame(time);
    await act(async () => pictures[0].finish());
    expectFull();
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBe('full');
    expect(frames.size).toBe(0);
  });

  it.each([{ event: 'wheel', timestamps: 0 }, { event: 'wheel', timestamps: 1 },
    { event: 'touchmove', timestamps: 0 }, { event: 'touchmove', timestamps: 1 }])(
    'rearms a $event-dismissed reveal with $timestamps timestamps and detects the next visible slow load', async ({ event, timestamps }) => {
    await toggle();
    if (timestamps) frame(0);
    await act(async () => fireEvent(screen.getByRole('textbox', { name: '实时编辑' }), new Event(event, { bubbles: true })));
    expectFull();
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBeNull();
    frame(80); frame(160);
    expect(frames.size, 'Only the theme marker cleanup may outlive an empty dismissed sample').toBe(0);
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBeNull();
    await toggle();
    expect(pictures).toHaveLength(2);
    frame(200); frame(280); frame(360);
    expectFull();
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBeNull();
    await act(async () => pictures[1].finish());
    expect(motion.level).toBe('reduced');
    expect(motion.reason).toBe('frame-in-flight');
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBe('frame-in-flight');
  });

  it('retains slow visible frames until a normally completed reveal ends', async () => {
    await toggle();
    frame(0); frame(80); frame(160);
    expectFull();
    expect(pictures[0].host.isConnected).toBe(true);
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBeNull();
    await act(async () => pictures[0].finish());
    expect(motion.level).toBe('reduced');
    expect(motion.reason).toBe('frame-in-flight');
  });

  it('keeps one connected sample through rapid theme reversals until the last picture finishes', async () => {
    await toggle();
    frame(0); frame(16);
    pictures[0].picture.style.clipPath = 'circle(38px at 200px 26px)';
    await toggle();
    expect(pictures[0].cancel).toHaveBeenCalledOnce();
    expect(pictures[1].host.isConnected).toBe(true);
    frame(80); frame(144);
    pictures[1].picture.style.clipPath = 'circle(20px at 200px 26px)';
    await toggle();
    frame(208); frame(272);
    expectFull();
    expect(sessionStorage.getItem('yunqi-motion-frame-in-flight')).toBeNull();
    await act(async () => pictures[2].finish());
    expect(motion.level).toBe('reduced');
    expect(motion.reason).toBe('frame-in-flight');
    expect(frames.size).toBe(0);
  });
});
