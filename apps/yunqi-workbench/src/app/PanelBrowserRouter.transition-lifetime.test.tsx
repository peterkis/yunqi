import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelBrowserRouter } from './PanelBrowserRouter';
import { PanelNavigation } from './PanelNavigation';
import { MotionProvider } from '../providers/MotionProvider';
import { ThemeProvider, useTheme } from '../providers/ThemeProvider';
import * as visuals from '../lib/outgoing-visual';

const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
const originalAnimations = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'getAnimations');
const pictures: { scope: string; host: HTMLElement; picture: HTMLElement; finish: () => void; cancel: ReturnType<typeof vi.fn> }[] = [];

function Page() {
  const location = useLocation();
  const { toggleTheme } = useTheme();
  return <><button onClick={toggleTheme}>切换主题</button>
    <main id="workbench-content" className="panel-shell__content" tabIndex={-1}>
      <output aria-label="实际浏览器路径">{location.pathname}</output><h2>{location.pathname}</h2>
    </main></>;
}
function historyStep(direction: 'back' | 'forward') {
  return new Promise<void>(resolve => {
    window.addEventListener('popstate', () => resolve(), { once: true });
    window.history[direction]();
  });
}

beforeEach(() => {
  pictures.length = 0;
  localStorage.setItem('yunqi-motion', 'full');
  sessionStorage.setItem('yunqi-motion-frame-rate', 'full');
  sessionStorage.setItem('yunqi-motion-frame-in-flight', 'full');
  vi.stubGlobal('CSS', { supports: () => true });
  vi.stubGlobal('matchMedia', undefined);
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLElement.prototype, 'getAnimations', { configurable: true, value: () => [] });
  vi.spyOn(visuals, 'createOutgoingVisual').mockImplementation(scope => {
    const host = document.createElement('div'); host.dataset.motionOutgoing = scope;
    const picture = document.createElement('div'); host.append(picture);
    picture.textContent = document.getElementById('workbench-content')?.textContent ?? '';
    let finish!: () => void; let reject!: (reason: unknown) => void;
    const finished = new Promise<void>((yes, no) => { finish = yes; reject = no; });
    const cancel = vi.fn(() => reject(new Error('cancelled')));
    Object.defineProperty(picture, 'getAnimations', { value: () => [{ finished, cancel }] });
    pictures.push({ scope, host, picture, finish, cancel });
    return { host, picture, mount: () => document.body.append(host), constrainReadingViewport: () => {} };
  });
});
afterEach(async () => {
  cleanup(); await Promise.resolve();
  for (const picture of pictures) picture.host.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear();
  for (const name of ['viewTransition', 'themeReveal', 'motionPhase', 'navigationDirection']) delete document.documentElement.dataset[name];
  if (originalTransition) Object.defineProperty(document, 'startViewTransition', originalTransition);
  else Reflect.deleteProperty(document, 'startViewTransition');
  if (originalAnimations) Object.defineProperty(HTMLElement.prototype, 'getAnimations', originalAnimations);
  else Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations');
});

describe.each([
  { parent: '/yunqi/current', child: '/yunqi/calculate' },
  { parent: '/yunqi/birth', child: '/yunqi/birth/classics' },
])('product browser history $parent ↔ $child', ({ parent, child }) => {
  it.each(['back', 'forward'] as const)('preserves the new %s slide during its synchronous POP commit and releases it on completion', async direction => {
    window.history.replaceState({ idx: 0, key: 'parent', usr: null }, '', parent);
    window.history.pushState({ idx: 1, key: 'child', usr: null }, '', child);
    if (direction === 'forward') await historyStep('back');
    const from = direction === 'back' ? child : parent;
    const target = direction === 'back' ? parent : child;
    render(<MotionProvider><ThemeProvider><PanelBrowserRouter><PanelNavigation><Page /></PanelNavigation></PanelBrowserRouter></ThemeProvider></MotionProvider>);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '切换主题' })));
    expect(pictures).toHaveLength(1); expect(pictures[0].scope).toBe('theme');
    expect(pictures[0].host.isConnected).toBe(true);
    await act(async () => historyStep(direction));
    expect(screen.getByLabelText('实际浏览器路径')).toHaveTextContent(target);
    expect(pictures).toHaveLength(2);
    const [oldTheme, newSlide] = pictures;
    expect(oldTheme.cancel).toHaveBeenCalledOnce(); expect(oldTheme.host.isConnected).toBe(false);
    expect(newSlide.scope).toBe('slide-fade'); expect(newSlide.picture).toHaveTextContent(from);
    expect(newSlide.cancel, 'POP commit must not cancel the transition that is preparing that commit').not.toHaveBeenCalled();
    expect(newSlide.host.isConnected).toBe(true);
    expect(document.documentElement).toHaveAttribute('data-motion-phase', 'playing');
    await act(async () => newSlide.finish());
    expect(newSlide.host.isConnected).toBe(false);
    expect(document.querySelector('[data-motion-outgoing]')).toBeNull();
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
    expect(document.documentElement).not.toHaveAttribute('data-view-transition');
    expect(document.documentElement).not.toHaveAttribute('data-navigation-direction');
  });
});
