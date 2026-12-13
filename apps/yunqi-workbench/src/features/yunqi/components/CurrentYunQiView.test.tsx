import { createClientStub, createLearningDto } from '../../../test/learning-fixtures';
import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { YunQiClient } from '@yunqi/client';
import type { YunQiLearningDto } from '@yunqi/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestWrapper } from '../../../test/test-utils';
import { CurrentYunQiView } from './CurrentYunQiView';
import { PanelDaylight } from './PanelDaylight';
import { SessionVisibility } from '../../../components/layout/SessionVisibility';
import { useMotion } from '../../../providers/MotionProvider';

const commits = vi.hoisted(() => ({ facts: vi.fn(), rows: vi.fn() }));
// Observe real component commits, including their original children and hooks.
vi.mock('./CurrentCalculationTimeline', async importOriginal => {
  const actual = await importOriginal<typeof import('./CurrentCalculationTimeline')>();
  const { Profiler } = await import('react');
  return { ...actual, CurrentCalculationTimeline: (props: ComponentProps<typeof actual.CurrentCalculationTimeline>) =>
    <Profiler id="calculation-facts" onRender={commits.facts}><actual.CurrentCalculationTimeline {...props} /></Profiler> };
});
vi.mock('./StageTimelineItem', async importOriginal => {
  const actual = await importOriginal<typeof import('./StageTimelineItem')>();
  const { Profiler } = await import('react');
  return { ...actual, StageTimelineItem: (props: ComponentProps<typeof actual.StageTimelineItem>) =>
    <Profiler id="timeline-row" onRender={commits.rows}><actual.StageTimelineItem {...props} /></Profiler> };
});

beforeEach(() => {
  commits.facts.mockClear(); commits.rows.mockClear();
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function MotionControl() {
  const { setPreference } = useMotion();
  return <button onClick={() => setPreference('off')}>关闭测试动效</button>;
}

describe('CurrentYunQiView', () => {
  it('renders loading while the current request is pending', async () => {
    const client: YunQiClient = {
      ...createClientStub(),
      getLearningCurrent: vi.fn(
        () => new Promise<YunQiLearningDto>(() => undefined),
      ),
      getYear: vi.fn(),
      calculate: vi.fn(),
    };

    render(<CurrentYunQiView />, {
      wrapper: createTestWrapper(client),
    });

    expect(document.querySelector('.current-loading .current-year-wheel')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent('正在加载');
  });

  it('renders a sanitized failure and retries through the query hook', async () => {
    const user = userEvent.setup();
    const client: YunQiClient = {
      ...createClientStub(),
      getLearningCurrent: vi
        .fn()
        .mockRejectedValueOnce(
          new Error('backend database password leaked'),
        )
        .mockResolvedValueOnce(createLearningDto()),
      getYear: vi.fn(),
      calculate: vi.fn(),
    };

    render(<CurrentYunQiView />, {
      wrapper: createTestWrapper(client),
    });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('加载失败');
    expect(alert).not.toHaveTextContent(
      'backend database password leaked',
    );

    await user.click(screen.getByRole('button', { name: '重试' }));

    expect(
      await screen.findByRole('region', {
        name: '全年\u202f·\u202f2026',
      }),
    ).toBeVisible();
    expect(client.getLearningCurrent).toHaveBeenCalledTimes(2);
  });

  it('maps successful current data into the read-only page', async () => {
    const client: YunQiClient = {
      ...createClientStub(),
      getLearningCurrent: vi
        .fn()
        .mockResolvedValue(createLearningDto()),
      getYear: vi.fn(),
      calculate: vi.fn(),
    };

    render(<CurrentYunQiView />, {
      wrapper: createTestWrapper(client),
    });

    expect(
      await screen.findByRole('region', {
        name: '全年\u202f·\u202f2026',
      }),
    ).toBeVisible();
    expect(screen.getByText('丙午')).toBeVisible();
    expect(client.getLearningCurrent).toHaveBeenCalledOnce();
  });

  it('refreshes the service snapshot at wake and shares an in-flight refresh', async () => {
    const dto = createLearningDto();
    const first: YunQiLearningDto = { ...dto, facts: { ...dto.facts,
      input: { ...dto.facts.input, localTime: '2026-06-19T10:59:59+08:00', epochMilliseconds: 1_781_837_999_000 },
    } };
    const next: YunQiLearningDto = { ...first, facts: { ...first.facts,
      input: { ...first.facts.input, localTime: '2026-06-19T11:00:00+08:00', epochMilliseconds: 1_781_838_000_000 },
      currentStepProgress: { elapsedRatio: 0.75, remainingCalendarDays: 9, endsOnInputDate: false },
    } };
    let finishRefresh!: (value: YunQiLearningDto) => void;
    const pending = new Promise<YunQiLearningDto>(resolve => { finishRefresh = resolve; });
    const getLearningCurrent = vi.fn().mockResolvedValueOnce(first).mockReturnValue(pending);
    const { container } = render(<><PanelDaylight watchReferenceClock={false} /><CurrentYunQiView /></>, {
      wrapper: createTestWrapper(createClientStub({ getLearningCurrent })),
    });
    await screen.findByText('丙午');
    const tint = container.querySelector('[data-panel-tint]')!;
    expect(tint).toHaveAttribute('data-panel-tint', 'morning');
    expect(getLearningCurrent).toHaveBeenCalledOnce();
    const wake = () => {
      vi.mocked(document.hasFocus).mockReturnValue(false);
      act(() => window.dispatchEvent(new Event('blur')));
      vi.mocked(document.hasFocus).mockReturnValue(true);
      act(() => window.dispatchEvent(new Event('focus')));
    };
    wake();
    expect(getLearningCurrent).toHaveBeenCalledTimes(2);
    wake();
    expect(getLearningCurrent).toHaveBeenCalledTimes(2);
    expect(tint).toHaveAttribute('data-panel-tint', 'morning');
    await act(async () => finishRefresh(next));

    await waitFor(() => expect(tint).toHaveAttribute('data-panel-tint', 'noon'));
    expect(container.querySelector('.fusion-progress-dot[data-kind="qi"]')).toHaveAttribute('data-progress', '0.75');
    expect(container.querySelector('.current-period-cell--remaining')).toHaveTextContent('还有 9 天');
    expect(getLearningCurrent).toHaveBeenCalledTimes(2);
  });

  it('pauses and resumes retained facts without rebuilding rows or losing their reading identity', async () => {
    const user = userEvent.setup();
    const observers: { targets: Set<Element>; disconnect: ReturnType<typeof vi.fn> }[] = [];
    class ReadingObserver {
      readonly targets = new Set<Element>();
      readonly disconnect = vi.fn();
      constructor() { observers.push(this); }
      observe(target: Element) { this.targets.add(target); }
      unobserve(target: Element) { this.targets.delete(target); }
    }
    vi.stubGlobal('IntersectionObserver', ReadingObserver);
    const dto = createLearningDto();
    const client = createClientStub({ getLearningCurrent: vi.fn().mockResolvedValue(dto) });
    const view = (visible: boolean) => <SessionVisibility.Provider value={visible}>
      <main><CurrentYunQiView /></main>
    </SessionVisibility.Provider>;
    const { container, rerender } = render(view(true), { wrapper: createTestWrapper(client) });
    await screen.findByText('丙午');
    const page = container.querySelector('.current-overview')!;
    await user.click(screen.getByText('其余阶段'));
    const timeline = container.querySelector<HTMLElement>('.current-chronicle[data-kind="qi"]')!;
    const firstRow = timeline.querySelector<HTMLElement>('.current-stage-row')!;
    const toggle = within(firstRow).getByRole('button');
    await user.click(toggle);
    const marker = timeline.querySelector('.current-stage-marker')!;
    const initialObservers = observers.filter(observer => observer.targets.has(marker));
    expect(initialObservers).toHaveLength(2);
    expect(firstRow).toHaveAttribute('data-expanded', 'true');
    commits.facts.mockClear(); commits.rows.mockClear();

    vi.mocked(document.hasFocus).mockReturnValue(false);
    act(() => window.dispatchEvent(new Event('blur')));
    expect(page).toHaveAttribute('data-fusion-awake', 'false');
    expect(client.getLearningCurrent).toHaveBeenCalledOnce();
    vi.mocked(document.hasFocus).mockReturnValue(true);
    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(client.getLearningCurrent).toHaveBeenCalledTimes(2));
    expect(page).toHaveAttribute('data-fusion-awake', 'true');

    rerender(view(false));
    expect(page).toHaveAttribute('data-fusion-awake', 'false');
    for (const observer of initialObservers) expect(observer.disconnect).toHaveBeenCalledOnce();
    expect(client.getLearningCurrent).toHaveBeenCalledTimes(2);
    rerender(view(true));
    await waitFor(() => expect(client.getLearningCurrent).toHaveBeenCalledTimes(3));
    expect(page).toHaveAttribute('data-fusion-awake', 'true');
    expect(observers.filter(observer => observer.targets.has(marker))).toHaveLength(4);
    expect(container.querySelector('.current-chronicle[data-kind="qi"]')).toBe(timeline);
    expect(timeline.querySelector('.current-stage-row')).toBe(firstRow);
    expect(firstRow).toHaveAttribute('data-expanded', 'true');
    expect(within(firstRow).getByRole('button')).toBe(toggle);
    expect(toggle).toHaveFocus();
    expect(commits.facts).not.toHaveBeenCalled();
    expect(commits.rows).not.toHaveBeenCalled();
  });

  it('renders a new service snapshot after waking while preserving an expanded row and its focus', async () => {
    const user = userEvent.setup();
    const dto = createLearningDto();
    const next: YunQiLearningDto = {
      ...dto,
      facts: { ...dto.facts,
        input: { ...dto.facts.input, localTime: '2026-06-19T15:31:00+08:00', epochMilliseconds: 1_781_854_260_000 },
        currentStepProgress: { elapsedRatio: 0.75, remainingCalendarDays: 9, endsOnInputDate: false },
      },
    };
    const client = createClientStub({
      getLearningCurrent: vi.fn().mockResolvedValueOnce(dto).mockResolvedValue(next),
    });
    const { container } = render(<main><PanelDaylight watchReferenceClock={false} /><CurrentYunQiView /></main>,
      { wrapper: createTestWrapper(client) });
    await screen.findByText('丙午');
    await user.click(screen.getByText('其余阶段'));
    const firstRow = container.querySelector<HTMLElement>('.current-chronicle[data-kind="qi"] .current-stage-row')!;
    const toggle = within(firstRow).getByRole('button');
    await user.click(toggle);
    commits.facts.mockClear(); commits.rows.mockClear();
    vi.mocked(document.hasFocus).mockReturnValue(false);
    act(() => window.dispatchEvent(new Event('blur')));
    vi.mocked(document.hasFocus).mockReturnValue(true);
    act(() => window.dispatchEvent(new Event('focus')));

    await waitFor(() => expect(container.querySelector('.fusion-progress-dot[data-kind="qi"]'))
      .toHaveAttribute('data-progress', '0.75'));
    expect(client.getLearningCurrent).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-panel-tint]')).toHaveAttribute('data-panel-tint', 'afternoon');
    expect(container.querySelector('.current-period-cell--remaining')).toHaveTextContent('还有 9 天');
    expect(container.querySelector('.current-chronicle[data-kind="qi"] .current-stage-row')).toBe(firstRow);
    expect(firstRow).toHaveAttribute('data-expanded', 'true');
    expect(within(firstRow).getByRole('button')).toBe(toggle);
    expect(toggle).toHaveFocus();
    expect(commits.facts).toHaveBeenCalled();
    expect(commits.rows).toHaveBeenCalled();
  });

  it('updates motion diagnostics and decoration state without recommitting unchanged facts', async () => {
    const user = userEvent.setup();
    const preference = localStorage.getItem('yunqi-motion');
    const idleFrameResult = sessionStorage.getItem('yunqi-motion-frame-rate');
    const inFlightFrameResult = sessionStorage.getItem('yunqi-motion-frame-in-flight');
    const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
    try {
      // Exercise the real provider with capable-browser inputs and completed frame probes.
      vi.stubGlobal('CSS', { supports: vi.fn((query: string) =>
        query === 'selector(:has(*))' || query === 'transition-behavior: allow-discrete') });
      Object.defineProperty(document, 'startViewTransition', { configurable: true, value: vi.fn() });
      localStorage.setItem('yunqi-motion', 'auto');
      sessionStorage.setItem('yunqi-motion-frame-rate', 'full');
      sessionStorage.setItem('yunqi-motion-frame-in-flight', 'full');
      let report!: (entries: { isIntersecting: boolean }[]) => void;
      const observe = vi.fn();
      const disconnect = vi.fn();
      vi.stubGlobal('IntersectionObserver', class {
        constructor(callback: typeof report) { report = callback; }
        observe = observe;
        disconnect = disconnect;
      });
      const client = createClientStub();
      const { container } = render(<><CurrentYunQiView /><MotionControl /></>, { wrapper: createTestWrapper(client) });
      await screen.findByText('丙午');
      const technical = container.querySelector<HTMLDetailsElement>('.current-technical')!;
      await user.click(within(technical).getByText('计算说明与版本'));
      const trace = within(technical).getByRole('region', { name: '追溯信息' });
      expect(trace).not.toHaveTextContent('动效 关闭');
      expect(trace).toHaveTextContent('动效 标准');
      expect(container.querySelector('.current-overview')).toHaveAttribute('data-fusion-running', 'true');
      commits.facts.mockClear(); commits.rows.mockClear();

      const card = container.querySelector('.current-overview__annual')!;
      expect(observe).toHaveBeenCalledWith(card);
      report([{ isIntersecting: false }]);
      expect(card).toHaveAttribute('data-annual-offscreen');
      report([{ isIntersecting: false }, { isIntersecting: true }]);
      expect(card).not.toHaveAttribute('data-annual-offscreen');
      report([{ isIntersecting: false }]);
      fireEvent.click(screen.getByRole('button', { name: '关闭测试动效' }));

      expect(disconnect).toHaveBeenCalled();
      report([{ isIntersecting: false }]);
      expect(card).not.toHaveAttribute('data-annual-offscreen');
      expect(trace).toHaveTextContent('动效 关闭');
      expect(container.querySelector('.current-overview')).toHaveAttribute('data-fusion-running', 'false');
      expect(commits.facts).not.toHaveBeenCalled();
      expect(commits.rows).not.toHaveBeenCalled();
      expect(client.getLearningCurrent).toHaveBeenCalledOnce();
    } finally {
      if (preference === null) localStorage.removeItem('yunqi-motion');
      else localStorage.setItem('yunqi-motion', preference);
      if (idleFrameResult === null) sessionStorage.removeItem('yunqi-motion-frame-rate');
      else sessionStorage.setItem('yunqi-motion-frame-rate', idleFrameResult);
      if (inFlightFrameResult === null) sessionStorage.removeItem('yunqi-motion-frame-in-flight');
      else sessionStorage.setItem('yunqi-motion-frame-in-flight', inFlightFrameResult);
      if (originalTransition) Object.defineProperty(document, 'startViewTransition', originalTransition);
      else Reflect.deleteProperty(document, 'startViewTransition');
    }
  });
});
