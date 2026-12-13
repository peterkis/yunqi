import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import type { YunQiClient } from '@yunqi/client';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../providers/AppProviders';
import { createWorkbenchQueryClient } from '../providers/QueryProvider';
import { fillBirthDate } from '../test/birth-input';
import { createClientStub, createLearningDto } from '../test/learning-fixtures';
import { createYunQiCalculationDto } from '../test/yunqi-fixtures';
import '../test/prepare-session-pages';
import { App } from './App';

const queryClients: QueryClient[] = [];

beforeEach(() => {
  // Only scheduling and cache write timestamps use this synthetic clock.
  // All displayed Beijing times still come from the service DTO fixtures.
  vi.useFakeTimers();
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  for (const client of queryClients.splice(0)) client.clear();
  vi.clearAllTimers();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function RouteProbe() {
  const navigate = useNavigate();
  return <>
    <button onClick={() => navigate('/yunqi/birth')}>Test birth route</button>
    <button onClick={() => navigate('/yunqi/current')}>Test current route</button>
  </>;
}

function mount(route: string, client: YunQiClient) {
  const queryClient = createWorkbenchQueryClient();
  queryClients.push(queryClient);
  return render(<MemoryRouter initialEntries={[route]}>
    <AppProviders queryClient={queryClient} yunqiClient={client}>
      <App /><RouteProbe />
    </AppProviders>
  </MemoryRouter>);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function referenceAt(localTime: string) {
  const dto = createYunQiCalculationDto();
  return { ...dto, input: { ...dto.input, localTime } };
}

function learningAt(localTime: string) {
  const dto = createLearningDto();
  return { ...dto, facts: referenceAt(localTime) };
}

async function advance(milliseconds = 1) {
  await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
}

function expectTint(tint: string) {
  expect(document.querySelector('[data-panel-tint]')).toHaveAttribute('data-panel-tint', tint);
}

describe('route-owned panel daylight', () => {
  it.each([0, 120_000])('keeps a fresh birth classics entry query-free after %i foreground milliseconds', async elapsed => {
    const client = createClientStub();
    mount('/yunqi/birth/classics', client);
    await advance(elapsed + 1);
    expect(screen.getByText('本页尚无出生对照，请先填写出生资料。')).toBeVisible();
    expect(client.getCurrent).not.toHaveBeenCalled();
    expect(client.getLearningCurrent).not.toHaveBeenCalled();
    expect(client.compareBirth).not.toHaveBeenCalled();
    expect(client.previewBirthDate).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
    });
    await advance();
    expect(client.getCurrent).not.toHaveBeenCalled();
  });

  it.each(['birth', 'classics', 'linked assessment'] as const)(
    'keeps the %s reference daylight when an earlier teaching request completes late',
    async destination => {
      const pending = deferred<ReturnType<typeof createLearningDto>>();
      const client = createClientStub({
        getLearningCurrent: vi.fn(() => pending.promise),
        getCurrent: vi.fn().mockResolvedValue(referenceAt('2026-12-04T11:00:00+08:00')),
      });
      mount('/yunqi/current', client);
      await advance();
      expect(client.getLearningCurrent).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole('button', { name: 'Test birth route' }));
      await advance();
      expectTint('noon');

      if (destination !== 'birth') {
        await fillBirthDate('1990-05-12');
        fireEvent.click(screen.getByRole('button', { name: '确认并对照' }));
        await advance();
        if (destination === 'classics') fireEvent.click(screen.getByRole('link', { name: '全部原文' }));
        else fireEvent.click(screen.getByRole('button', { name: '开始体质测评' }));
        await advance();
      }
      const referenceCalls = vi.mocked(client.getCurrent).mock.calls.length;
      await advance(10);
      pending.resolve(learningAt('2026-12-04T10:59:59+08:00'));
      await advance();
      expectTint('noon');
      expect(client.getLearningCurrent).toHaveBeenCalledOnce();
      if (destination === 'classics') {
        await advance(120_000);
        expect(client.getCurrent).toHaveBeenCalledTimes(referenceCalls);
        expectTint('noon');
      }
    },
  );

  it('keeps current-route daylight when an earlier reference request completes late', async () => {
    const pending = deferred<ReturnType<typeof createYunQiCalculationDto>>();
    const client = createClientStub({
      getCurrent: vi.fn(() => pending.promise),
      getLearningCurrent: vi.fn().mockResolvedValue(learningAt('2026-12-04T11:00:00+08:00')),
    });
    mount('/yunqi/birth', client);
    await advance();
    expect(client.getCurrent).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Test current route' }));
    await advance();
    expectTint('noon');
    await advance(10);
    pending.resolve(referenceAt('2026-12-04T10:59:59+08:00'));
    await advance();
    expectTint('noon');
    expect(client.getLearningCurrent).toHaveBeenCalledOnce();
  });

  it('reuses the available snapshot until the active route first receives its clock', async () => {
    const pending = deferred<ReturnType<typeof createYunQiCalculationDto>>();
    const client = createClientStub({
      getCurrent: vi.fn(() => pending.promise),
      getLearningCurrent: vi.fn().mockResolvedValue(learningAt('2026-12-04T10:59:59+08:00')),
    });
    mount('/yunqi/current', client);
    await advance();
    expectTint('morning');
    fireEvent.click(screen.getByRole('button', { name: 'Test birth route' }));
    await advance();
    expectTint('morning');
    pending.resolve(referenceAt('2026-12-04T11:00:00+08:00'));
    await advance();
    expectTint('noon');
  });
});
