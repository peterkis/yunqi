import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../../test/prepare-session-pages';
import { AppRoutes } from '../../../../app/AppRoutes';
import { fillBirthDate } from '../../../../test/birth-input';
import { createClientStub } from '../../../../test/learning-fixtures';
import { createTestWrapper } from '../../../../test/test-utils';

vi.mock('../../../../providers/MotionProvider', async importOriginal => ({
  ...await importOriginal<typeof import('../../../../providers/MotionProvider')>(),
  useMotionLevel: () => 'full',
}));

let tokens: HTMLStyleElement;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
  tokens = document.createElement('style');
  tokens.textContent = '.birth-edit-sheet { --birth-sheet-close: 600ms; }';
  document.head.append(tokens);
});
afterEach(() => { tokens.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('birth edit sessions reopen from committed data', () => {
  it.each([20, 600])('discards invalid local fields when reopened %sms after Escape', async gap => {
    const client = createClientStub();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<AppRoutes />, { wrapper: createTestWrapper(client, '/yunqi/birth') });
    await fillBirthDate('1990-05-12');
    await user.click(screen.getByRole('button', { name: '确认并对照' }));
    await screen.findByRole('region', { name: '出生与当前运气对照结果' });
    const summary = () => within(screen.getByRole('group', { name: '出生资料摘要' }));
    await user.click(summary().getByRole('button', { name: '修改' }));
    const oldSheet = screen.getByRole('dialog', { name: '修改出生信息' });
    const oldForm = within(within(oldSheet).getByRole('form', { name: '出生运气输入' }));
    const month = oldForm.getByRole('textbox', { name: '月' });
    fireEvent.change(month, { target: { value: '99' } });
    expect(month).toHaveValue('05');
    expect(month).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('出生月须为 1–12')).toBeVisible();
    expect(oldForm.getByRole('button', { name: '确认并对照' })).toBeDisabled();

    fireEvent.keyDown(month, { key: 'Escape' });
    expect(oldSheet).not.toHaveAttribute('open');
    expect(summary().getByRole('button', { name: '修改' })).toHaveFocus();
    act(() => { vi.advanceTimersByTime(gap); });
    fireEvent.click(summary().getByRole('button', { name: '修改' }));

    const reopenedSheet = screen.getByRole('dialog', { name: '修改出生信息' });
    const reopenedForm = within(within(reopenedSheet).getByRole('form', { name: '出生运气输入' }));
    const year = reopenedForm.getByRole<HTMLInputElement>('textbox', { name: '年' });
    expect(year).toHaveValue('1990');
    expect(year).toHaveFocus();
    expect([year.selectionStart, year.selectionEnd]).toEqual([0, 4]);
    expect(reopenedForm.getByRole('textbox', { name: '月' })).toHaveValue('05');
    expect(reopenedForm.getByRole('textbox', { name: '月' })).not.toHaveAttribute('aria-invalid');
    expect(reopenedForm.getByRole('textbox', { name: '日' })).toHaveValue('12');
    expect(screen.queryByText('出生月须为 1–12')).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(reopenedForm.getByRole('button', { name: '确认并对照' })).toBeEnabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    const settledSheet = screen.getByRole('dialog', { name: '修改出生信息' });
    expect(settledSheet).toHaveAttribute('open');
    const settledForm = within(within(settledSheet).getByRole('form', { name: '出生运气输入' }));
    expect(settledForm.getByRole('button', { name: '确认并对照' })).toBeEnabled();
    expect(client.compareBirth).toHaveBeenCalledExactlyOnceWith({ birthDate: '1990-05-12' });
    await fillBirthDate('1992-05-12');
    fireEvent.submit(within(screen.getByRole('dialog', { name: '修改出生信息' })).getByRole('form', { name: '出生运气输入' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(client.compareBirth).toHaveBeenCalledTimes(2);
    expect(client.compareBirth).toHaveBeenNthCalledWith(2, { birthDate: '1992-05-12' });
    expect(screen.getByRole('group', { name: '出生资料摘要' })).toHaveTextContent('1992-05-12');
  });

  it('does not replay an old Enter when the same-date preview arrives after a rapid reopen', async () => {
    const originalPreview = createClientStub().previewBirthDate;
    let finishPreview!: (value: Awaited<ReturnType<typeof originalPreview>>) => void;
    let previewValue!: Awaited<ReturnType<typeof originalPreview>>;
    const client = createClientStub({ previewBirthDate: vi.fn()
      .mockImplementationOnce(originalPreview)
      .mockImplementationOnce(async request => {
        previewValue = await originalPreview(request);
        return new Promise<Awaited<ReturnType<typeof originalPreview>>>(resolve => { finishPreview = resolve; });
      })
      .mockImplementation(originalPreview) });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<AppRoutes />, { wrapper: createTestWrapper(client, '/yunqi/birth') });
    await fillBirthDate('1990-05-12');
    await user.click(screen.getByRole('button', { name: '确认并对照' }));
    await screen.findByRole('region', { name: '出生与当前运气对照结果' });
    await user.click(screen.getByRole('button', { name: '修改' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(180); });
    expect(client.previewBirthDate).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(screen.getByRole('textbox', { name: '年' }), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('textbox', { name: '年' }), { key: 'Escape' });
    act(() => { vi.advanceTimersByTime(20); });
    fireEvent.click(screen.getByRole('button', { name: '修改' }));
    await act(async () => { finishPreview(previewValue); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByRole('dialog', { name: '修改出生信息' })).toHaveAttribute('open');
    expect(screen.getByRole('textbox', { name: '年' })).toHaveFocus();
    expect(screen.getByRole('button', { name: '确认并对照' })).toBeEnabled();
    expect(client.compareBirth).toHaveBeenCalledOnce();

    const month = screen.getByRole('textbox', { name: '月' });
    fireEvent.change(month, { target: { value: '99' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(month).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: '确认并对照' })).toBeDisabled();
    await user.click(month);
    await user.keyboard('05');
    expect(month).toHaveValue('05');
    expect(month).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('button', { name: '确认并对照' })).toBeEnabled();
  });
});
