import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../../test/prepare-session-pages';
import { App } from '../../../../app/App';
import { AppProviders } from '../../../../providers/AppProviders';
import { createWorkbenchQueryClient } from '../../../../providers/QueryProvider';
import { createClientStub } from '../../../../test/learning-fixtures';
import { createYunQiCalculationDto } from '../../../../test/yunqi-fixtures';

let focused = true;
const queryClients: QueryClient[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  focused = true;
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  onlineManager.setOnline(true);
});

afterEach(() => {
  cleanup();
  for (const client of queryClients.splice(0)) client.clear();
  onlineManager.setOnline(true);
  vi.clearAllTimers();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function referenceAt(date: string) {
  const dto = createYunQiCalculationDto();
  return { ...dto, input: { ...dto.input, localTime: date + 'T12:00:00+08:00' } };
}

function mount(client = createClientStub()) {
  const queryClient = createWorkbenchQueryClient();
  queryClients.push(queryClient);
  render(<MemoryRouter initialEntries={['/yunqi/birth']}>
    <AppProviders queryClient={queryClient} yunqiClient={client}><App /></AppProviders>
  </MemoryRouter>);
  return client;
}

async function advance(milliseconds = 1) {
  await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
}

async function reconnect() {
  act(() => onlineManager.setOnline(false));
  await advance();
  act(() => onlineManager.setOnline(true));
  await advance();
}

const input = () => screen.getByRole('textbox', { name: '年龄' });

describe('birth entry shares the awake reference clock', () => {
  it.each(['folded', 'hidden session', 'blurred'] as const)(
    'does not refresh the real retained birth form on reconnect while %s, then catches up once on wake',
    async state => {
      const client = mount(createClientStub({
        getCurrent: vi.fn().mockResolvedValue(referenceAt('2026-12-04')),
      }));
      await advance();
      expect(client.getCurrent).toHaveBeenCalledOnce();
      fireEvent.change(input(), { target: { value: '25' } });
      const form = screen.getByRole('form', { name: '出生运气输入' });
      expect(screen.getByText('推算 2001 年')).toBeVisible();

      if (state === 'folded') {
        fireEvent.click(screen.getByRole('button', { name: '收起为贴顶刘海' }));
        await advance(1_000);
        expect(form).not.toBeVisible();
      } else if (state === 'hidden session') {
        fireEvent.click(screen.getByRole('link', { name: '当下运气' }));
        await advance(1_000);
        expect(form).not.toBeVisible();
      } else {
        act(() => { focused = false; window.dispatchEvent(new Event('blur')); });
        await advance();
      }
      await advance(120_000);
      expect(client.getCurrent).toHaveBeenCalledOnce();
      await reconnect();
      expect(client.getCurrent).toHaveBeenCalledOnce();

      if (state === 'folded') {
        fireEvent.click(screen.getByRole('button', { name: /^速览运气通/ }));
        await advance(1_000);
        fireEvent.click(screen.getByRole('button', { name: /^展开运气通/ }));
      } else if (state === 'hidden session') fireEvent.click(screen.getByRole('link', { name: '先天对照' }));
      else act(() => { focused = true; window.dispatchEvent(new Event('focus')); });
      await advance(1_000);
      expect(screen.getByRole('form', { name: '出生运气输入' })).toBeVisible();
      expect(input()).toHaveValue('25');
      expect(client.getCurrent).toHaveBeenCalledTimes(2);
      expect(client.compareBirth).not.toHaveBeenCalled();
      expect(client.compareBirthYear).not.toHaveBeenCalled();
      expect(client.previewBirthDate).not.toHaveBeenCalled();

      await reconnect();
      expect(client.getCurrent).toHaveBeenCalledTimes(3);
    },
  );

  it('keeps the explicit fresh-date check before confirming an age-based birth request', async () => {
    const client = mount(createClientStub({
      getCurrent: vi.fn().mockResolvedValueOnce(referenceAt('2026-12-04'))
        .mockResolvedValue(referenceAt('2026-12-05')),
    }));
    await advance();
    fireEvent.change(input(), { target: { value: '25' } });
    expect(client.getCurrent).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: '仅按年份对照' }));
    await advance();
    expect(client.getCurrent).toHaveBeenCalledTimes(2);
    expect(screen.getByText('北京日期已变更，请重新核对并确认。')).toBeVisible();
    expect(client.compareBirth).not.toHaveBeenCalled();
    expect(client.compareBirthYear).not.toHaveBeenCalled();
  });
});
