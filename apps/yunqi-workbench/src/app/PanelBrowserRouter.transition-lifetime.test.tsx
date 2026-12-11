import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { CSSProperties } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelBrowserRouter } from './PanelBrowserRouter';
import { PanelNavigation } from './PanelNavigation';
import { MotionProvider } from '../providers/MotionProvider';
import { ThemeProvider, useTheme } from '../providers/ThemeProvider';
import * as visuals from '../lib/outgoing-visual';
import { getPanelRoute } from './routes';

const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
const originalAnimations = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'getAnimations');
const originalAnimate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate');
const pictures: { scope: string; host: HTMLElement; picture: HTMLElement; finish: () => void;
  cancel: ReturnType<typeof vi.fn>; reverse: ReturnType<typeof vi.fn> }[] = [];

function Page() {
  const location = useLocation();
  const { toggleTheme } = useTheme();
  return <div className="panel-shell" data-route={getPanelRoute(location.pathname).id}><button onClick={toggleTheme}>切换主题</button>
    <main id="workbench-content" className="panel-shell__content" tabIndex={-1}
      style={{ '--motion-shared-axis': '480ms', '--ease-shared-axis': 'cubic-bezier(0.32, 0.72, 0, 1)' } as CSSProperties}>
      <output aria-label="实际浏览器路径">{location.pathname}</output><h2>{location.pathname}</h2>
    </main></div>;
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
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: vi.fn() });
  const makePicture = (scope: string) => {
    const host = document.createElement('div'); host.dataset.motionOutgoing = scope;
    const picture = document.createElement('div'); host.append(picture);
    picture.textContent = document.getElementById('workbench-content')?.textContent ?? '';
    let finish!: () => void; let reject!: (reason: unknown) => void;
    const finished = new Promise<void>((yes, no) => { finish = yes; reject = no; });
    const cancel = vi.fn(() => reject(new Error('cancelled')));
    const reverse = vi.fn();
    const animation = { finished, cancel, reverse, playState: 'running' };
    Object.defineProperty(picture, 'getAnimations', { value: () => [animation] });
    Object.defineProperty(picture, 'animate', { value: () => animation });
    pictures.push({ scope, host, picture, finish, cancel, reverse });
    return { host, picture, mount: () => document.body.append(host) };
  };
  vi.spyOn(visuals, 'createOutgoingVisual').mockImplementation(scope => ({ ...makePicture(scope), constrainReadingViewport: () => {} }));
  vi.spyOn(visuals, 'createOutgoingSectionVisual').mockImplementation(scope => ({ ...makePicture(scope), copy: document.createElement('main'), restoreScroll: () => {} }));
});

it('reverses an unfinished shared axis on consecutive history steps without rebuilding the pictures', async () => {
  window.history.replaceState({ idx: 0, key: 'parent', usr: null }, '', '/yunqi/current');
  window.history.pushState({ idx: 1, key: 'child', usr: null }, '', '/yunqi/calculate');
  await historyStep('back');
  render(<MotionProvider><ThemeProvider><PanelBrowserRouter><PanelNavigation><Page /></PanelNavigation></PanelBrowserRouter></ThemeProvider></MotionProvider>);
  await act(async () => historyStep('forward'));
  expect(pictures).toHaveLength(2);
  expect(document.documentElement).toHaveAttribute('data-navigation-direction', 'forward');

  await act(async () => historyStep('back'));
  expect(screen.getByLabelText('实际浏览器路径')).toHaveTextContent('/yunqi/current');
  expect(document.documentElement).toHaveAttribute('data-navigation-direction', 'backward');
  expect(pictures.every(picture => picture.host.isConnected && picture.reverse.mock.calls.length === 1)).toBe(true);

  await act(async () => historyStep('forward'));
  expect(screen.getByLabelText('实际浏览器路径')).toHaveTextContent('/yunqi/calculate');
  expect(pictures).toHaveLength(2);
  expect(pictures.every(picture => picture.host.isConnected && picture.reverse.mock.calls.length === 2)).toBe(true);

  await act(async () => { for (const picture of pictures) picture.finish(); });
  expect(document.querySelector('[data-motion-outgoing="shared-axis"]')).toBeNull();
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
  if (originalAnimate) Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimate);
  else Reflect.deleteProperty(HTMLElement.prototype, 'animate');
});

describe.each([
  { parent: '/yunqi/current', child: '/yunqi/calculate', scope: 'shared-axis' },
  { parent: '/yunqi/current', child: '/yunqi/year/2026', scope: 'shared-axis' },
  { parent: '/yunqi/birth', child: '/yunqi/birth/classics', scope: 'slide-fade' },
])('product browser history $parent ↔ $child', ({ parent, child, scope }) => {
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
    expect(pictures).toHaveLength(scope === 'shared-axis' ? 3 : 2);
    const [oldTheme, ...slides] = pictures;
    expect(oldTheme.cancel).toHaveBeenCalledOnce(); expect(oldTheme.host.isConnected).toBe(false);
    expect(slides[0].picture).toHaveTextContent(from);
    if (slides[1]) expect(slides[1].picture).toHaveTextContent(target);
    for (const slide of slides) {
      expect(slide.scope).toBe(scope);
      expect(slide.cancel, 'POP commit must not cancel the transition that is preparing that commit').not.toHaveBeenCalled();
      expect(slide.host.isConnected).toBe(true);
    }
    expect(document.documentElement).toHaveAttribute('data-motion-phase', 'playing');
    await act(async () => { for (const slide of slides) slide.finish(); });
    expect(slides.every(slide => !slide.host.isConnected)).toBe(true);
    expect(document.querySelector('[data-motion-outgoing]')).toBeNull();
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
    expect(document.documentElement).not.toHaveAttribute('data-view-transition');
    expect(document.documentElement).not.toHaveAttribute('data-navigation-direction');
  });
});
