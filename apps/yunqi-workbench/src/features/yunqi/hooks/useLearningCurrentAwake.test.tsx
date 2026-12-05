import { act, cleanup, render, screen } from '@testing-library/react';
import { focusManager, onlineManager } from '@tanstack/react-query';
import type { YunQiClient } from '@yunqi/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelExpanded, SessionVisibility } from '../../../components/layout/SessionVisibility';
import { connectDesktop, trackDesktopFoldedWindow } from '../../../providers/desktop-host';
import { createWorkbenchQueryClient, QueryProvider } from '../../../providers/QueryProvider';
import { YunQiClientProvider } from '../../../providers/YunQiClientProvider';
import { createClientStub, createLearningDto } from '../../../test/learning-fixtures';
import { createTestWrapper } from '../../../test/test-utils';
import { useLearningCurrentQuery } from './useLearningQueries';

function mediaQuery(query: string, initial = false) {
  let matches = initial;
  const events = new EventTarget();
  return {
    value: {
      get matches() { return matches; },
      media: query,
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    } as unknown as MediaQueryList,
    update(next: boolean) {
      matches = next;
      events.dispatchEvent(new Event('change'));
    },
  };
}

let focused = true;
let strip: ReturnType<typeof mediaQuery>;

beforeEach(() => {
  // This clock controls query scheduling only; displayed times come from DTOs.
  vi.useFakeTimers();
  focused = true;
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  strip = mediaQuery('(max-height: 8px)');
  const mediaQueries = new Map([['(max-height: 8px)', strip]]);
  vi.stubGlobal('matchMedia', (query: string) => {
    let media = mediaQueries.get(query);
    if (!media) {
      media = mediaQuery(query);
      mediaQueries.set(query, media);
    }
    return media.value;
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function snapshot(localTime: string) {
  const dto = createLearningDto();
  return {
    ...dto,
    facts: { ...dto.facts, input: { ...dto.facts.input, localTime } },
  };
}

function ApiClock({ enabled }: { enabled: boolean }) {
  const query = useLearningCurrentQuery(enabled);
  return <output aria-label="API local time">
    {query.data?.facts.input.localTime ?? 'No snapshot'}
  </output>;
}

interface ViewState { enabled?: boolean; visible?: boolean }

function mount(client: YunQiClient, initial: ViewState = {}) {
  const Wrapper = createTestWrapper(client);
  const draw = ({ enabled = true, visible = true }: ViewState) => <Wrapper>
    <SessionVisibility.Provider value={visible}>
      <div hidden={!visible}><ApiClock enabled={enabled} /></div>
    </SessionVisibility.Provider>
  </Wrapper>;
  const view = render(draw(initial));
  return { ...view, update: (next: ViewState) => view.rerender(draw(next)) };
}

async function advance(milliseconds: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
}

function expectTime(value: string) {
  expect(screen.getByLabelText('API local time')).toHaveTextContent(value);
}

describe('current learning query awake lifetime', () => {
  it('allows its first unfocused load, pauses minute polling and catches up once on focus', async () => {
    focused = false;
    const first = '2026-06-19T09:00:02+08:00';
    const resumed = '2026-06-19T11:37:14+08:00';
    const getLearningCurrent = vi.fn()
      .mockResolvedValueOnce(snapshot(first))
      .mockResolvedValue(snapshot(resumed));
    mount(createClientStub({ getLearningCurrent }));
    await advance(1);
    expect(getLearningCurrent).toHaveBeenCalledOnce();
    expectTime(first);

    await advance(120_000);
    expect(getLearningCurrent).toHaveBeenCalledOnce();
    expectTime(first);
    act(() => { focused = true; window.dispatchEvent(new Event('focus')); });
    await advance(1);
    expect(getLearningCurrent).toHaveBeenCalledTimes(2);
    expectTime(resumed);

    act(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await advance(100);
    expect(getLearningCurrent).toHaveBeenCalledTimes(2);
    expect(getLearningCurrent).toHaveBeenCalledWith();
  });

  it('stops minute polling in the native strip and resumes with one fresh API snapshot and one interval', async () => {
    const first = '2026-06-19T10:00:02+08:00';
    const minute = '2026-06-19T10:01:09+08:00';
    const resumed = '2026-06-19T14:15:16+08:00';
    const nextMinute = '2026-06-19T14:16:20+08:00';
    const getLearningCurrent = vi.fn()
      .mockResolvedValueOnce(snapshot(first))
      .mockResolvedValueOnce(snapshot(minute))
      .mockResolvedValueOnce(snapshot(resumed))
      .mockResolvedValue(snapshot(nextMinute));
    mount(createClientStub({ getLearningCurrent }));
    await advance(1);
    expect(getLearningCurrent).toHaveBeenCalledOnce();

    await advance(60_000);
    expect(getLearningCurrent).toHaveBeenCalledTimes(2);
    expectTime(minute);
    act(() => strip.update(true));
    await advance(120_000);
    expect(getLearningCurrent).toHaveBeenCalledTimes(2);
    expectTime(minute);

    act(() => strip.update(false));
    await advance(1);
    expect(getLearningCurrent).toHaveBeenCalledTimes(3);
    expectTime(resumed);
    act(() => {
      strip.update(false);
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await advance(100);
    expect(getLearningCurrent).toHaveBeenCalledTimes(3);
    await advance(59_000);
    expect(getLearningCurrent).toHaveBeenCalledTimes(3);
    await advance(1_000);
    expect(getLearningCurrent).toHaveBeenCalledTimes(4);
    expectTime(nextMinute);
  });

  it('keeps the desktop clock asleep when only the notch regains native focus, then refreshes once on expansion', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const first = '2026-06-19T10:00:02+08:00';
    const resumed = '2026-06-19T14:15:16+08:00';
    const invoke = vi.fn()
      .mockResolvedValueOnce({ status: 200, data: { data: snapshot(first) } })
      .mockResolvedValue({ status: 200, data: { data: snapshot(resumed) } });
    const desktop = connectDesktop({ invoke }, { listen: vi.fn() });
    const stopTracking = trackDesktopFoldedWindow(strip.value);
    const draw = (expanded: boolean) => <QueryProvider client={desktop.queryClient}>
      <YunQiClientProvider client={desktop.client}>
        <PanelExpanded.Provider value={expanded}>
          <SessionVisibility.Provider value={true}><ApiClock enabled /></SessionVisibility.Provider>
        </PanelExpanded.Provider>
      </YunQiClientProvider>
    </QueryProvider>;
    const view = render(draw(true));
    try {
      await advance(1);
      expect(invoke).toHaveBeenCalledOnce();
      expectTime(first);
      view.rerender(draw(false));
      act(() => {
        strip.update(true);
        focused = false;
        window.dispatchEvent(new Event('blur'));
      });
      expect(focusManager.isFocused()).toBe(false);
      await advance(120_000);
      expect(invoke).toHaveBeenCalledOnce();

      // The real host restores Query focus when its strip becomes a notch.
      // The panel is still folded, so this must not refresh the learning clock.
      act(() => {
        strip.update(false);
        focused = true;
        window.dispatchEvent(new Event('focus'));
      });
      expect(focusManager.isFocused()).toBe(true);
      await advance(1);
      expect(invoke).toHaveBeenCalledOnce();
      expectTime(first);

      view.rerender(draw(true));
      await advance(1);
      expect(invoke).toHaveBeenCalledTimes(2);
      expectTime(resumed);
      act(() => {
        strip.update(false);
        window.dispatchEvent(new Event('focus'));
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await advance(100);
      expect(invoke).toHaveBeenCalledTimes(2);
      await advance(60_000);
      expect(invoke).toHaveBeenCalledTimes(3);
    } finally {
      view.unmount();
      stopTracking();
      desktop.queryClient.clear();
      focusManager.setFocused(undefined);
    }
  });

  it.each(['blur', 'folded'] as const)('ignores reconnect while %s, catches up once on wake and refreshes on awake reconnect', async reason => {
    const first = '2026-06-19T09:00:02+08:00';
    const resumed = '2026-06-19T11:37:14+08:00';
    const reconnected = '2026-06-19T11:37:19+08:00';
    const getLearningCurrent = vi.fn()
      .mockResolvedValueOnce(snapshot(first))
      .mockResolvedValueOnce(snapshot(resumed))
      .mockResolvedValue(snapshot(reconnected));
    const client = createClientStub({ getLearningCurrent });
    const queryClient = createWorkbenchQueryClient();
    const draw = (expanded: boolean) => <QueryProvider client={queryClient}>
      <YunQiClientProvider client={client}>
        <PanelExpanded.Provider value={expanded}>
          <SessionVisibility.Provider value={true}><ApiClock enabled /></SessionVisibility.Provider>
        </PanelExpanded.Provider>
      </YunQiClientProvider>
    </QueryProvider>;
    onlineManager.setOnline(true);
    const view = render(draw(true));
    try {
      await advance(1);
      expect(getLearningCurrent).toHaveBeenCalledOnce();
      expectTime(first);
      if (reason === 'blur') act(() => { focused = false; window.dispatchEvent(new Event('blur')); });
      else view.rerender(draw(false));

      act(() => onlineManager.setOnline(false));
      await advance(1);
      act(() => onlineManager.setOnline(true));
      await advance(1);
      expect(getLearningCurrent).toHaveBeenCalledOnce();
      expectTime(first);

      if (reason === 'blur') act(() => { focused = true; window.dispatchEvent(new Event('focus')); });
      else view.rerender(draw(true));
      await advance(1);
      expect(getLearningCurrent).toHaveBeenCalledTimes(2);
      expectTime(resumed);

      act(() => onlineManager.setOnline(false));
      await advance(1);
      expect(getLearningCurrent).toHaveBeenCalledTimes(2);
      act(() => onlineManager.setOnline(true));
      await advance(1);
      expect(getLearningCurrent).toHaveBeenCalledTimes(3);
      expectTime(reconnected);
    } finally {
      view.unmount();
      queryClient.clear();
      onlineManager.setOnline(true);
    }
  });

  it.each([
    ['disabled', false, true],
    ['hidden session', true, false],
  ] as const)('does not fetch in a %s state and resumes only once even with a cached snapshot', async (_label, enabled, visible) => {
    const localTime = '2026-06-19T12:34:56+08:00';
    const getLearningCurrent = vi.fn().mockResolvedValue(snapshot(localTime));
    const view = mount(createClientStub({ getLearningCurrent }), { enabled, visible });
    await advance(120_000);
    expect(getLearningCurrent).not.toHaveBeenCalled();

    act(() => { focused = false; window.dispatchEvent(new Event('blur')); });
    await advance(1);
    act(() => { focused = true; window.dispatchEvent(new Event('focus')); });
    await advance(1);
    expect(getLearningCurrent).not.toHaveBeenCalled();

    view.update({ enabled: true, visible: true });
    await advance(1);
    expect(getLearningCurrent).toHaveBeenCalledOnce();
    expectTime(localTime);
    view.update({ enabled, visible });
    await advance(120_000);
    expect(getLearningCurrent).toHaveBeenCalledOnce();

    view.update({ enabled: true, visible: true });
    await advance(1);
    expect(getLearningCurrent).toHaveBeenCalledTimes(2);
    expectTime(localTime);
  });
});
