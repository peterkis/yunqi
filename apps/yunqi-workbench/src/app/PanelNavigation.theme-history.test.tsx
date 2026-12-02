import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter, MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelNavigation } from './PanelNavigation';
import { MotionProvider } from '../providers/MotionProvider';
import { ThemeProvider, useTheme } from '../providers/ThemeProvider';
import * as visuals from '../lib/outgoing-visual';
import { skipActiveOutgoingViewTransition } from '../lib/outgoing-view-transition';

const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
let navigate: ReturnType<typeof useNavigate>;
let picture: HTMLDivElement;
let host: HTMLDivElement;
let cancel: ReturnType<typeof vi.fn>;

function YearView() {
  navigate = useNavigate();
  const location = useLocation();
  const { toggleTheme } = useTheme();
  return <>
    <button onClick={toggleTheme}>切换主题</button>
    <main id="workbench-content" tabIndex={-1}>
      <output aria-label="年度路由">{location.pathname}</output>
      <h2>{location.pathname === '/yunqi/year' ? '请选择年份' : location.pathname.endsWith('2025') ? '乙巳 · 2025' : '甲辰 · 2024'}</h2>
    </main>
  </>;
}

beforeEach(() => {
  localStorage.setItem('yunqi-motion', 'full');
  sessionStorage.setItem('yunqi-motion-frame-rate', 'full');
  sessionStorage.setItem('yunqi-motion-frame-in-flight', 'full');
  vi.stubGlobal('CSS', { supports: () => true });
  vi.stubGlobal('matchMedia', undefined);
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: vi.fn() });
  vi.spyOn(visuals, 'createOutgoingVisual').mockImplementation(scope => {
    host = document.createElement('div');
    host.dataset.motionOutgoing = scope;
    picture = document.createElement('div');
    picture.textContent = document.getElementById('workbench-content')?.textContent ?? '';
    host.append(picture);
    let reject!: (reason: unknown) => void;
    const finished = new Promise<void>((_, no) => { reject = no; });
    cancel = vi.fn(() => reject(new Error('cancelled')));
    Object.defineProperty(picture, 'getAnimations', { value: () => [{ finished, cancel }] });
    return { host, picture, mount: () => document.body.append(host), constrainReadingViewport: () => {} };
  });
});

afterEach(async () => {
  skipActiveOutgoingViewTransition();
  cleanup();
  await Promise.resolve();
  host?.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  localStorage.clear(); sessionStorage.clear();
  delete document.documentElement.dataset.viewTransition;
  delete document.documentElement.dataset.themeReveal;
  delete document.documentElement.dataset.motionPhase;
  if (originalTransition) Object.defineProperty(document, 'startViewTransition', originalTransition);
  else Reflect.deleteProperty(document, 'startViewTransition');
});

describe('theme picture across same-area history', () => {
  it.each(['push', 'replace'] as const)('keeps a navigation picture preparing its own %s commit alive', async method => {
    render(<MotionProvider><ThemeProvider><MemoryRouter initialEntries={['/yunqi/year/2024']} useTransitions={false}>
      <PanelNavigation><YearView /></PanelNavigation>
    </MemoryRouter></ThemeProvider></MotionProvider>);
    await act(async () => { void navigate('/yunqi/current', { replace: method === 'replace' }); });
    expect(screen.getByLabelText('年度路由')).toHaveTextContent('/yunqi/current');
    expect(host.dataset.motionOutgoing).toBe('navigation');
    expect(host.isConnected, 'The picture prepared for this commit must reach playback').toBe(true);
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each(['memory', 'browser'] as const)('removes the pending-year theme picture when a %s replace commits the resolved year', async router => {
    const contents = <PanelNavigation><YearView /></PanelNavigation>;
    window.history.replaceState({ idx: 0, key: 'pending-year', usr: null }, '', '/yunqi/year');
    render(<MotionProvider><ThemeProvider>{router === 'memory'
      ? <MemoryRouter initialEntries={['/yunqi/year']} useTransitions={false}>{contents}</MemoryRouter>
      : <BrowserRouter useTransitions={false}>{contents}</BrowserRouter>}
    </ThemeProvider></MotionProvider>);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '切换主题' })));
    expect(picture).toHaveTextContent('请选择年份');
    expect(host.isConnected).toBe(true);
    await act(async () => { void navigate('/yunqi/year/2024', { replace: true }); });
    expect(screen.getByLabelText('年度路由')).toHaveTextContent('/yunqi/year/2024');
    expect(screen.getByRole('heading')).toHaveTextContent('甲辰 · 2024');
    expect(host.isConnected, 'A committed year cannot remain covered by the pending-year theme picture').toBe(false);
    expect(cancel).toHaveBeenCalledOnce();
    expect(document.documentElement).not.toHaveAttribute('data-theme-reveal');
  });

  it.each(['memory', 'browser'] as const)('removes the 2025 theme picture before a %s POP paints 2024', async router => {
    const contents = <PanelNavigation><YearView /></PanelNavigation>;
    window.history.replaceState({ idx: 0, key: 'year-2024', usr: null }, '', '/yunqi/year/2024');
    if (router === 'browser') window.history.pushState({ idx: 1, key: 'year-2025', usr: null }, '', '/yunqi/year/2025');
    render(<MotionProvider><ThemeProvider>{router === 'memory'
      ? <MemoryRouter initialEntries={['/yunqi/year/2024', '/yunqi/year/2025']} initialIndex={1} useTransitions={false}>{contents}</MemoryRouter>
      : <BrowserRouter useTransitions={false}>{contents}</BrowserRouter>}
    </ThemeProvider></MotionProvider>);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '切换主题' })));
    expect(picture).toHaveTextContent('乙巳 · 2025');
    expect(host.isConnected).toBe(true);
    expect(host.style.opacity).not.toBe('0');
    if (router === 'memory') {
      await act(async () => { void navigate(-1); });
    } else {
      await act(async () => {
        const popped = new Promise<void>(resolve => window.addEventListener('popstate', () => resolve(), { once: true }));
        window.history.back();
        await popped;
      });
    }
    expect(screen.getByLabelText('年度路由')).toHaveTextContent('/yunqi/year/2024');
    expect(screen.getByRole('heading')).toHaveTextContent('甲辰 · 2024');
    expect(host.isConnected, 'No 2025 picture may remain over the committed 2024 page').toBe(false);
    expect(cancel).toHaveBeenCalledOnce();
    expect(document.documentElement).not.toHaveAttribute('data-theme-reveal');
  });
});
