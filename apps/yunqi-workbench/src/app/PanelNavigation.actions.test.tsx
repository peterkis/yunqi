import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelShell } from '../components/layout/PanelShell';
import { PanelView } from '../components/layout/PanelView';
import { MotionProvider } from '../providers/MotionProvider';
import { ThemeProvider } from '../providers/ThemeProvider';

vi.mock('../lib/outgoing-view-transition', () => ({
  startOutgoingViewTransition: vi.fn((commit: () => void) => {
    commit();
    return { ready: Promise.resolve(), updateCallbackDone: Promise.resolve(),
      finished: Promise.resolve(), skipTransition: vi.fn() };
  }),
  skipActiveOutgoingViewTransition: vi.fn(),
}));

const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
let navigate: ReturnType<typeof useNavigate>;
let publishAction: (label: string | undefined) => void;

function AssessmentAction() {
  navigate = useNavigate();
  const location = useLocation();
  const [label, setLabel] = useState<string | undefined>('开始体质测评');
  publishAction = setLabel;
  return <PanelView actions={location.pathname === '/yunqi/birth' && label
    ? <button data-return-focus="birth-assessment-entry" onClick={() => { void navigate('/yunqi/constitution'); }}>{label}</button>
    : undefined} />;
}

function mount() {
  render(<MemoryRouter initialEntries={['/yunqi/birth']} useTransitions={false}>
    <MotionProvider><ThemeProvider><PanelShell><AssessmentAction /><Routes>
      <Route path="/yunqi/birth" element={<>
        <h2>出生与当前运气对照结果</h2>
        <details><summary>计算说明与版本</summary><p>计算口径</p></details>
      </>} />
      <Route path="/yunqi/constitution" element={<h2>本次体质测评</h2>} />
    </Routes></PanelShell></ThemeProvider></MotionProvider>
  </MemoryRouter>);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.setItem('yunqi-motion-frame-rate', 'full');
  sessionStorage.setItem('yunqi-motion-frame-in-flight', 'full');
  vi.stubGlobal('CSS', { supports: () => true });
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear();
  delete document.documentElement.dataset.navigationDirection;
  delete document.documentElement.dataset.viewTransition;
  if (originalTransition) Object.defineProperty(document, 'startViewTransition', originalTransition);
  else Reflect.deleteProperty(document, 'startViewTransition');
});

describe('navigation from pinned panel actions', () => {
  it('restores the same pinned entry after its slot remounts with a changed label', async () => {
    const user = userEvent.setup();
    mount();
    const main = screen.getByRole('main');
    screen.getByText('计算说明与版本').focus();
    main.scrollTop = 211;
    const original = screen.getByRole('button', { name: '开始体质测评' });
    original.focus();
    await user.keyboard('{Enter}');
    await act(async () => { publishAction(undefined); void navigate(-1); });
    expect(original.isConnected).toBe(false);
    expect(main).toHaveFocus();
    await act(async () => { publishAction('继续作答 · 已答 1/26'); });
    await waitFor(() => expect(screen.getByRole('button', { name: '继续作答 · 已答 1/26' })).toHaveFocus());
    expect(main.scrollTop).toBe(211);
  });

  it.each(['header', 'navigation'] as const)('keeps the last reading control when focus moves to the %s before leaving', async destination => {
    const user = userEvent.setup();
    mount();
    const main = screen.getByRole('main');
    screen.getByText('计算说明与版本').focus();
    main.scrollTop = 153;
    if (destination === 'header') {
      screen.getByRole('button', { name: '切换至深色主题' }).focus();
      await act(async () => { void navigate('/yunqi/constitution'); });
    } else {
      screen.getByRole('link', { name: '体质量表' }).focus();
      await user.keyboard('{Enter}');
    }
    await act(async () => { void navigate(-1); });
    expect(screen.getByText('计算说明与版本')).toHaveFocus();
    expect(main.scrollTop).toBe(153);
  });

  it.each(['full', 'reduced', 'off'])('returns focus to the pinned action after leaving a disclosure, preserving the reading position in %s', async level => {
    localStorage.setItem('yunqi-motion', level);
    const user = userEvent.setup();
    mount();
    const main = screen.getByRole('main');
    const summary = screen.getByText('计算说明与版本');
    summary.focus();
    expect(summary).toHaveFocus();
    main.scrollTop = 211;
    const start = screen.getByRole('button', { name: '开始体质测评' });
    // The browser flow owns actual Tab order; this seam records the same two
    // native focusin events without jsdom's closed-details tab calculation.
    start.focus();
    expect(start).toHaveFocus();
    expect(main.contains(start)).toBe(false);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: '本次体质测评' })).toBeVisible();
    expect(main.scrollTop).toBe(0);
    await act(async () => { void navigate(-1); });
    await waitFor(() => expect(screen.getByRole('button', { name: '开始体质测评' })).toHaveFocus());
    expect(main.scrollTop).toBe(211);
    expect(screen.getByText('计算说明与版本')).not.toHaveFocus();
  });
});
