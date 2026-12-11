import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelShell } from '../components/layout/PanelShell';
import { startOutgoingViewTransition } from '../lib/outgoing-view-transition';
import { MotionProvider } from '../providers/MotionProvider';
import { ThemeProvider } from '../providers/ThemeProvider';
import * as sharedAxis from './shared-axis-transition';

vi.mock('../lib/outgoing-view-transition', () => ({
  startOutgoingViewTransition: vi.fn(), skipActiveOutgoingViewTransition: vi.fn(),
}));

const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
let showEntry: () => void;
let initiallyVisible = true;
const snapshots: { old: string; next: string; direction?: string }[] = [];
const start = vi.mocked(startOutgoingViewTransition);
function completedTransition() {
  return { ready: Promise.resolve(), updateCallbackDone: Promise.resolve(),
    finished: Promise.resolve(), skipTransition: vi.fn() };
}
function commitTransition(callback: () => void) {
  const old = screen.getByRole('main').textContent!;
  callback();
  const direction = document.documentElement.dataset.navigationDirection;
  snapshots.push({ old, next: screen.getByRole('main').textContent!, direction });
  return completedTransition();
}

function Current() {
  const [visible, setVisible] = useState(initiallyVisible);
  showEntry = () => setVisible(true);
  return <>{visible ? <Link to="/yunqi/current/classics">原文入口</Link> : <p>查询中</p>}
    <Link to="/yunqi/year">年度入口</Link></>;
}
function Annual() {
  const navigate = useNavigate();
  return <button onClick={() => { void navigate('/yunqi/year/2025', { replace: true }); }}>改年份</button>;
}
function Reader() {
  const navigate = useNavigate();
  return <><p>原文内容</p><button onClick={() => { void navigate(-1); }}>历史返回</button></>;
}
function LocationProbe() {
  const navigate = useNavigate();
  return <><output aria-label="测试路径">{useLocation().pathname}</output>
    <button onClick={() => navigate(-1)}>测试浏览器后退</button></>;
}
function mount(initialEntry = '/yunqi/current') {
  return render(<MemoryRouter initialEntries={[initialEntry]} useTransitions={false}>
    <MotionProvider><ThemeProvider><LocationProbe /><PanelShell><Routes>
      <Route path="/yunqi/current" element={<Current />} />
      <Route path="/yunqi/current/classics" element={<Reader />} />
      <Route path="/yunqi/year/:year?" element={<Annual />} />
      <Route path="/yunqi/birth" element={<p>出生输入</p>} />
      <Route path="/yunqi/constitution" element={<p>性别选择</p>} />
    </Routes></PanelShell></ThemeProvider></MotionProvider>
  </MemoryRouter>);
}

beforeEach(() => {
  initiallyVisible = true; snapshots.length = 0; start.mockReset().mockImplementation(commitTransition);
  localStorage.clear(); sessionStorage.setItem('yunqi-motion-frame-rate', 'full');
  sessionStorage.setItem('yunqi-motion-frame-in-flight', 'full');
  vi.stubGlobal('CSS', { supports: () => true });
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: vi.fn() });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear();
  delete document.documentElement.dataset.navigationDirection;
  delete document.documentElement.dataset.viewTransition;
  if (originalTransition) Object.defineProperty(document, 'startViewTransition', originalTransition);
  else Reflect.deleteProperty(document, 'startViewTransition');
});

describe('panel router navigation', () => {
  it.each([undefined, 'theme', 'slide-fade'] as const)('captures before publishing navigation attributes from %s', previousScope => {
    let captured: { scope?: string; direction?: string; requestedScope?: string } | undefined;
    start.mockImplementationOnce((callback, options) => {
      captured = {
        scope: document.documentElement.dataset.viewTransition,
        direction: document.documentElement.dataset.navigationDirection,
        requestedScope: options?.scope,
      };
      return commitTransition(callback);
    });
    mount();
    const previousDirection = previousScope === undefined ? undefined : 'backward';
    if (previousScope !== undefined) {
      document.documentElement.dataset.viewTransition = previousScope;
      document.documentElement.dataset.navigationDirection = previousDirection!;
    }
    fireEvent.click(screen.getByRole('link', { name: '体质量表' }));
    // Assert outside the mock: snapshot errors are intentionally caught by the runtime helper.
    expect(captured).toEqual({ scope: previousScope, direction: previousDirection, requestedScope: 'navigation' });
    expect(document.documentElement).toHaveAttribute('data-view-transition', 'navigation');
    expect(document.documentElement).toHaveAttribute('data-navigation-direction', 'forward');
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/constitution$/);
    expect(screen.getByRole('main')).toHaveFocus();
    expect(start).toHaveBeenCalledOnce();
  });

  it('commits the route, heading and focus synchronously while animation readiness and completion remain pending', () => {
    start.mockImplementationOnce(callback => {
      callback();
      return {
        ready: new Promise<void>(() => {}),
        updateCallbackDone: Promise.resolve(),
        finished: new Promise<void>(() => {}),
        skipTransition: vi.fn(),
      };
    });
    mount();
    fireEvent.click(screen.getByRole('link', { name: '原文入口' }));
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/current\/classics$/);
    expect(screen.getByRole('heading', { name: '原文与释义' })).toBeVisible();
    expect(screen.getByText('原文内容')).toBeVisible();
    expect(screen.getByRole('main')).toHaveFocus();
    expect(start).toHaveBeenCalledOnce();
  });

  it.each(['throw', 'skip', 'callback-rejection'])('commits navigation exactly once after transition %s, including a late callback', async failure => {
    let lateCallback!: () => void;
    start.mockImplementationOnce(callback => {
      lateCallback = callback;
      if (failure === 'throw') throw new Error('snapshot unavailable');
      if (failure === 'skip') callback();
      return {
        ...completedTransition(),
        ready: Promise.reject(new Error('transition skipped')),
        updateCallbackDone: failure === 'skip'
          ? Promise.resolve()
          : Promise.reject(new Error('callback not attempted')),
      };
    });
    mount();
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: '原文入口' })); });
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/current\/classics$/);
    expect(screen.getByRole('heading', { name: '原文与释义' })).toBeVisible();
    expect(screen.getByText('原文内容')).toBeVisible();
    expect(screen.getByRole('main')).toHaveFocus();
    expect(start).toHaveBeenCalledOnce();

    await act(async () => { lateCallback(); });
    fireEvent.click(screen.getByRole('button', { name: '历史返回' }));
    // One back must reach the origin; a duplicate commit would stay in classics.
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/current$/);
    expect(screen.getByRole('link', { name: '原文入口' })).toBeVisible();
  });

  it('commits main changes inside the transition callback and orders sibling and drilldown directions', () => {
    mount();
    const main = screen.getByRole('main');
    main.scrollTop = 90;
    fireEvent.click(screen.getByRole('link', { name: '体质量表' }));
    expect(main).toHaveFocus(); expect(main.scrollTop).toBe(0);
    fireEvent.click(screen.getByRole('link', { name: '先天对照' }));
    fireEvent.click(screen.getByRole('link', { name: '当下运气' }));
    const entry = screen.getByRole('link', { name: '原文入口' });
    entry.focus(); main.scrollTop = 140;
    fireEvent.click(entry);
    expect(main).toHaveFocus(); expect(main.scrollTop).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByRole('link', { name: '原文入口' })).toHaveFocus();
    expect(main.scrollTop).toBe(140);
    expect(snapshots.map(snapshot => snapshot.direction)).toEqual(['forward', 'backward', 'backward', 'forward', 'backward']);
    expect(snapshots[0]).toMatchObject({ old: '原文入口年度入口', next: '性别选择' });
    expect(snapshots[3]).toMatchObject({ old: '原文入口年度入口', next: '原文内容历史返回' });
    expect(start).toHaveBeenCalledTimes(5);
  });

  it.each(['reduced', 'off', 'missing-api'])('restores scroll and the remounted entry without depending on animations in %s', mode => {
    if (mode === 'missing-api') Reflect.deleteProperty(document, 'startViewTransition');
    else localStorage.setItem('yunqi-motion', mode);
    mount();
    const main = screen.getByRole('main');
    for (const position of [134, 267]) {
      const entry = screen.getByRole('link', { name: '原文入口' });
      entry.focus(); main.scrollTop = position;
      fireEvent.click(entry);
      fireEvent.click(screen.getByRole('button', { name: '返回' }));
      expect(main.scrollTop).toBe(position);
      expect(screen.getByRole('link', { name: '原文入口' })).toHaveFocus();
    }
    expect(start).not.toHaveBeenCalled();
    expect(document.documentElement).toHaveAttribute('data-view-transition', 'navigation-fallback');
  });

  it('restores the same key on browser history back', () => {
    mount();
    const entry = screen.getByRole('link', { name: '原文入口' });
    entry.focus(); screen.getByRole('main').scrollTop = 199;
    fireEvent.click(entry);
    fireEvent.click(screen.getByRole('button', { name: '历史返回' }));
    expect(screen.getByRole('link', { name: '原文入口' })).toHaveFocus();
    expect(screen.getByRole('main').scrollTop).toBe(199);
  });

  it('retains the origin through in-area replace/year edits and preserves control focus', () => {
    const axis = vi.spyOn(sharedAxis, 'sharedAxisTransition');
    mount();
    const entry = screen.getByRole('link', { name: '年度入口' });
    entry.focus(); screen.getByRole('main').scrollTop = 155;
    fireEvent.click(entry);
    const change = screen.getByRole('button', { name: '改年份' });
    change.focus(); screen.getByRole('main').scrollTop = 45;
    fireEvent.click(change);
    expect(change).toHaveFocus(); expect(screen.getByRole('main').scrollTop).toBe(45);
    expect(axis).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(axis).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('link', { name: '年度入口' })).toHaveFocus();
    expect(screen.getByRole('main').scrollTop).toBe(155);
  });

  it('retries restoration when the returning query renders its entry later', async () => {
    mount();
    const entry = screen.getByRole('link', { name: '原文入口' });
    entry.focus(); screen.getByRole('main').scrollTop = 188;
    fireEvent.click(entry);
    initiallyVisible = false;
    const back = screen.getByRole('button', { name: '返回' });
    back.focus();
    fireEvent.click(back);
    expect(screen.getByRole('main')).toHaveFocus();
    await act(async () => { showEntry(); });
    await waitFor(() => expect(screen.getByRole('link', { name: '原文入口' })).toHaveFocus());
    expect(screen.getByRole('main').scrollTop).toBe(188);
  });

  it('preserves synchronous navigation and history when obsolete callbacks and animation completions arrive late', async () => {
    const callbacks: (() => void)[] = [];
    const finishes: (() => void)[] = [];
    start.mockImplementation(callback => {
      callbacks.push(callback);
      callback();
      return { ...completedTransition(), finished: new Promise<void>(resolve => { finishes.push(resolve); }) };
    });
    mount();
    fireEvent.click(screen.getByRole('link', { name: '体质量表' }));
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/constitution$/);
    fireEvent.click(screen.getByRole('link', { name: '先天对照' }));
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/birth$/);
    await act(async () => { callbacks[1](); callbacks[0](); finishes[0](); });
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/birth$/);
    fireEvent.click(screen.getByRole('link', { name: '体质量表' }));
    fireEvent.click(screen.getByRole('button', { name: '测试浏览器后退' }));
    await act(async () => { callbacks[2](); finishes[2](); finishes[1](); });
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/birth$/);
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('keeps newer navigation attributes when an uncommitted older callback arrives late', () => {
    let lateCallback!: () => void;
    start.mockImplementationOnce(callback => {
      lateCallback = callback;
      return {
        ready: new Promise<void>(() => {}),
        updateCallbackDone: new Promise<void>(() => {}),
        finished: new Promise<void>(() => {}),
        skipTransition: vi.fn(),
      };
    });
    mount('/yunqi/birth');
    fireEvent.click(screen.getByRole('link', { name: '体质量表' }));
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/birth$/);
    fireEvent.click(screen.getByRole('link', { name: '当下运气' }));
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/current$/);
    expect(document.documentElement).toHaveAttribute('data-view-transition', 'navigation');
    expect(document.documentElement).toHaveAttribute('data-navigation-direction', 'backward');

    act(() => { lateCallback(); });
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/current$/);
    expect(document.documentElement).toHaveAttribute('data-view-transition', 'navigation');
    expect(document.documentElement).toHaveAttribute('data-navigation-direction', 'backward');
    expect(screen.getByRole('main')).toHaveFocus();
    expect(start).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: '测试浏览器后退' }));
    expect(screen.getByLabelText('测试路径')).toHaveTextContent(/^\/yunqi\/birth$/);
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('uses main as the direct-visit return target and never writes navigation state to storage', () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    const view = mount('/yunqi/current/classics');
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByRole('main')).toHaveFocus();
    expect(screen.getByRole('main').scrollTop).toBe(0);
    expect(storage).not.toHaveBeenCalled();
    view.unmount(); storage.mockRestore();
  });
});
