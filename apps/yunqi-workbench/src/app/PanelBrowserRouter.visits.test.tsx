import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PanelBrowserRouter } from './PanelBrowserRouter';
import { PanelNavigation } from './PanelNavigation';
import { trackPanelHistory, usePanelVisits } from './panel-visit-history';

function mount() {
  const initial = 'current';
  window.history.replaceState({ idx: 0, key: initial, usr: null }, '', '/yunqi/current');
  let sessions!: Map<string, string>;
  function Page() {
    const { pathname, key } = useLocation();
    const records = usePanelVisits<string>();
    useLayoutEffect(() => {
      sessions = records.current;
      sessions.set(key, pathname);
    }, [key, pathname, records]);
    return <main id="workbench-content" tabIndex={0}>
      {pathname === '/yunqi/current' && <Link to="/yunqi/year/2025">年度入口</Link>}
      {pathname === '/yunqi/year/2025' && <>
        <Link to="/yunqi/calculate" state={{ fromAnnualYear: 2025 }}>指定时点</Link>
        <Link replace to="/yunqi/year/2025" state={{ annualStep: 3 }}>替换阶段</Link>
        <Link to="/yunqi/current">回到当下</Link>
      </>}
      {pathname === '/yunqi/calculate' && <Link to="/yunqi/year/2025">回到年度</Link>}
    </main>;
  }
  const view = render(<PanelBrowserRouter><PanelNavigation><Page /></PanelNavigation></PanelBrowserRouter>);
  return { sessions, initial, main: screen.getByRole('main'), unmount: view.unmount };
}

async function step(direction: 'back' | 'forward') {
  await act(async () => {
    const popped = new Promise<void>(resolve => window.addEventListener('popstate', () => resolve(), { once: true }));
    window.history[direction]();
    await popped;
  });
}

function follow(name: string) {
  const link = screen.getByRole('link', { name });
  link.focus();
  fireEvent.click(link);
  return window.history.state.key as string;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.navigationDirection;
  delete document.documentElement.dataset.viewTransition;
});

it('reclaims disposed entries only once on back and forward and detaches on unmount', async () => {
  const first = new EventTarget();
  const year = new EventTarget();
  const subscribe = vi.spyOn(year, 'addEventListener');
  const navigation = { currentEntry: first };
  vi.stubGlobal('navigation', navigation);
  const { sessions, initial, unmount } = mount();
  navigation.currentEntry = year;
  const old = follow('年度入口');
  navigation.currentEntry = first;
  await step('back');
  navigation.currentEntry = year;
  await step('forward');
  expect(subscribe).toHaveBeenCalledOnce();
  expect([...sessions.keys()]).toEqual([initial, old]);
  navigation.currentEntry = new EventTarget();
  const replacement = follow('替换阶段');
  year.dispatchEvent(new Event('dispose'));
  expect([...sessions.keys()]).toEqual([initial, replacement]);
  first.dispatchEvent(new Event('dispose'));
  expect([...sessions.keys()]).toEqual([replacement]);
  unmount();
  navigation.currentEntry.dispatchEvent(new Event('dispose'));
  expect(sessions.has(replacement)).toBe(true);
});

it('keeps the original parent chain of a forward visit through a legacy replace', async () => {
  vi.stubGlobal('navigation', undefined);
  const { sessions, initial, main } = mount();
  main.scrollTop = 360;
  const year = follow('年度入口');
  main.scrollTop = 185;
  const child = follow('指定时点');
  await step('back');
  expect(main.scrollTop).toBe(185);
  const replacement = follow('替换阶段');
  expect(sessions.has(year)).toBe(false);
  expect(sessions.has(child)).toBe(true);
  main.scrollTop = 27;
  await step('forward');
  follow('回到年度');
  expect(main.scrollTop).toBe(185);
  expect(screen.getByRole('link', { name: '指定时点' })).toHaveFocus();
  follow('回到当下');
  expect(main.scrollTop).toBe(360);
  expect(screen.getByRole('link', { name: '年度入口' })).toHaveFocus();
  await step('back');
  await step('back');
  await step('back');
  expect(window.history.state.key).toBe(replacement);
  const next = follow('回到当下');
  expect([...sessions.keys()]).toEqual([initial, replacement, next]);
});

it('never guesses a history limit or deletes unseen slots on an unknown POP', () => {
  vi.stubGlobal('navigation', undefined);
  const records = new Map<string, number>([['first', 0]]);
  const entries = trackPanelHistory('first', new Set([records]));
  for (let i = 1; i <= 100; ++i) {
    entries.change(String(i), 'PUSH');
    records.set(String(i), i);
  }
  entries.change('first', 'POP');
  expect(records.size).toBe(101);
  entries.change('90', 'POP');
  entries.change('new', 'PUSH');
  expect(records.size).toBe(91);
  entries.change('unknown', 'POP');
  entries.change('other', 'PUSH');
  expect(records.size).toBe(91);
});
