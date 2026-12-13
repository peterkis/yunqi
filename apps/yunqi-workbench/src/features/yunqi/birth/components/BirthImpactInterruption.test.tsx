import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../../test/prepare-session-pages';
import { AppRoutes } from '../../../../app/AppRoutes';
import { birthSubmitButton, fillBirthDate, panelActions } from '../../../../test/birth-input';
import { answerByKey } from '../../../../test/constitution-input';
import { createBirthComparisonDto, createClientStub } from '../../../../test/learning-fixtures';
import { createTestWrapper } from '../../../../test/test-utils';

vi.mock('../../../../providers/MotionProvider', async importOriginal => ({
  ...await importOriginal<typeof import('../../../../providers/MotionProvider')>(),
  useMotionLevel: () => 'full',
}));

function HistoryControls() {
  const navigate = useNavigate();
  const location = useLocation();
  return <div role="group" aria-label="测试历史">
    <button onClick={() => navigate(-1)}>历史后退</button>
    <button onClick={() => navigate(1)}>历史前进</button>
    <output aria-label="测试路径">{location.pathname}</output>
  </div>;
}

function historyButton(name: '历史后退' | '历史前进') {
  return within(screen.getByRole('group', { name: '测试历史' })).getByRole('button', { name });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function startAnsweredSession(client: ReturnType<typeof createClientStub>) {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(<><AppRoutes /><HistoryControls /></>, { wrapper: createTestWrapper(client, '/yunqi/birth') });
  await fillBirthDate('1990-05-12');
  await user.click(birthSubmitButton());
  await screen.findByRole('region', { name: '出生与当前运气对照结果' });
  await user.click(panelActions().getByRole('button', { name: '开始体质测评' }));
  const form = await screen.findByRole('form', { name: '中医体质量表' });
  await user.click(within(form).getByRole('radio', { name: '男性量表' }));
  await answerByKey(user, '3');
  expect(within(form).getByRole('img', { name: /已答 1 \/ 8/ })).toBeVisible();
  await user.click(screen.getByRole('link', { name: '先天对照' }));
  return { user, answeredForm: form };
}

function confirmThenBack(name: string) {
  const dialog = screen.getByRole('alertdialog');
  expect(dialog).toHaveAccessibleDescription(/关联量表已答的 1 题/);
  expect(within(dialog).getByRole('button', { name: '取消' })).toHaveFocus();
  // JSDOM does not load birth.css. Preserve the actual standard-mode exit
  // interval so this test reaches the native interruption window.
  dialog.style.setProperty('--birth-modal-close', '280ms');
  fireEvent.click(within(dialog).getByRole('button', { name }));
  // Browser Back can interrupt a modal's exit before another timer fires.
  fireEvent.click(historyButton('历史后退'));
  expect(screen.getByLabelText('测试路径')).toHaveTextContent('/yunqi/constitution');
}

describe('birth impact confirmation interrupted by browser history', () => {
  it('commits clearing birth data and linked answers before the dialog can unmount', async () => {
    const client = createClientStub();
    const { user, answeredForm } = await startAnsweredSession(client);
    await user.click(screen.getByRole('button', { name: '清空本次资料' }));
    confirmThenBack('确认清空');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    fireEvent.click(historyButton('历史前进'));

    expect(screen.queryByRole('group', { name: '出生资料摘要' })).not.toBeInTheDocument();
    expect(answeredForm).not.toBeInTheDocument();
    expect(screen.getByRole('form', { name: '出生运气输入' })).toBeVisible();
    expect(client.compareBirth).toHaveBeenCalledOnce();
  });

  it('starts a confirmed replacement once and clears linked answers only after success despite immediate Back', async () => {
    let resolveReplacement!: (value: ReturnType<typeof createBirthComparisonDto>) => void;
    const client = createClientStub({ compareBirth: vi.fn()
      .mockResolvedValueOnce(createBirthComparisonDto())
      .mockImplementationOnce(() => new Promise<ReturnType<typeof createBirthComparisonDto>>(resolve => { resolveReplacement = resolve; })) });
    const { user, answeredForm } = await startAnsweredSession(client);
    await user.click(screen.getByRole('button', { name: '修改' }));
    await fillBirthDate('1991-06-01');
    await user.click(birthSubmitButton());
    confirmThenBack('确认替换');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });

    expect(client.compareBirth).toHaveBeenCalledTimes(2);
    expect(client.compareBirth).toHaveBeenNthCalledWith(2, { birthDate: '1991-06-01' });
    expect(answeredForm).toBeInTheDocument();
    expect(within(answeredForm).getByRole('img', { name: /已答 1 \/ 8/, hidden: true })).toBeInTheDocument();
    await act(async () => { resolveReplacement(createBirthComparisonDto()); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(answeredForm).not.toBeInTheDocument();
    fireEvent.click(historyButton('历史前进'));
    expect(screen.getByRole('group', { name: '出生资料摘要' })).toHaveTextContent('1991-06-01');
    expect(client.compareBirth).toHaveBeenCalledTimes(2);
  });

  it('retains the original birth data and answers when an immediately confirmed replacement fails after Back', async () => {
    let rejectReplacement!: (error: Error) => void;
    const client = createClientStub({ compareBirth: vi.fn()
      .mockResolvedValueOnce(createBirthComparisonDto())
      .mockImplementationOnce(() => new Promise<ReturnType<typeof createBirthComparisonDto>>((_resolve, reject) => { rejectReplacement = reject; })) });
    const { user, answeredForm } = await startAnsweredSession(client);
    await user.click(screen.getByRole('button', { name: '修改' }));
    await fillBirthDate('1991-06-01');
    await user.click(birthSubmitButton());
    confirmThenBack('确认替换');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(client.compareBirth).toHaveBeenCalledTimes(2);
    await act(async () => { rejectReplacement(new Error('comparison unavailable')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(answeredForm).toBeVisible();
    expect(within(answeredForm).getByRole('img', { name: /已答 1 \/ 8/ })).toBeVisible();
    fireEvent.click(historyButton('历史前进'));
    expect(screen.getByRole('group', { name: '出生资料摘要' })).toHaveTextContent('1990-05-12');
    expect(client.compareBirth).toHaveBeenCalledTimes(2);
  });
});

describe('subsequent birth intent during a decided visual exit', () => {
  it('allows a replacement to be submitted again immediately after cancellation', async () => {
    const client = createClientStub();
    const { user, answeredForm } = await startAnsweredSession(client);
    await user.click(screen.getByRole('button', { name: '修改' }));
    await fillBirthDate('1991-06-01');
    await user.click(birthSubmitButton());
    const previous = screen.getByRole('alertdialog');
    previous.style.setProperty('--birth-modal-close', '280ms');
    fireEvent.click(within(previous).getByRole('button', { name: '取消' }));
    expect(client.compareBirth).toHaveBeenCalledOnce();
    expect(answeredForm).toBeInTheDocument();

    fireEvent.submit(screen.getByRole('form', { name: '出生运气输入' }));
    const current = screen.getByRole('alertdialog');
    current.style.setProperty('--birth-modal-close', '280ms');
    expect(current).not.toBe(previous);
    expect(within(current).getByRole('button', { name: '取消' })).toHaveFocus();
    fireEvent.click(within(current).getByRole('button', { name: '确认替换' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(client.compareBirth).toHaveBeenCalledTimes(2);
    expect(client.compareBirth).toHaveBeenNthCalledWith(2, { birthDate: '1991-06-01' });
    expect(answeredForm).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: '出生资料摘要' })).toHaveTextContent('1991-06-01');
  });

  it('allows a newly entered date to submit before the previous clear finishes exiting', async () => {
    const client = createClientStub();
    const { user, answeredForm } = await startAnsweredSession(client);
    await user.click(screen.getByRole('button', { name: '清空本次资料' }));
    const previous = screen.getByRole('alertdialog');
    previous.style.setProperty('--birth-modal-close', '280ms');
    fireEvent.click(within(previous).getByRole('button', { name: '确认清空' }));
    expect(answeredForm).not.toBeInTheDocument();
    await fillBirthDate('1991-06-01');
    expect(previous).toBeInTheDocument();
    await user.click(birthSubmitButton());
    expect(client.compareBirth).toHaveBeenCalledTimes(2);
    expect(client.compareBirth).toHaveBeenNthCalledWith(2, { birthDate: '1991-06-01' });
    expect(screen.getByRole('group', { name: '出生资料摘要' })).toHaveTextContent('1991-06-01');
  });

  it('keeps a newly opened confirmation past the previous exit deadline', async () => {
    const client = createClientStub();
    const { user } = await startAnsweredSession(client);
    await user.click(screen.getByRole('button', { name: '清空本次资料' }));
    const previous = screen.getByRole('alertdialog');
    previous.style.setProperty('--birth-modal-close', '280ms');
    fireEvent.click(within(previous).getByRole('button', { name: '确认清空' }));
    act(() => { vi.advanceTimersByTime(80); });
    fireEvent.change(screen.getByRole('textbox', { name: '年' }), { target: { value: '1991' } });
    await user.click(screen.getByRole('button', { name: '清空本次资料' }));
    const current = screen.getByRole('alertdialog');
    current.style.setProperty('--birth-modal-close', '280ms');
    expect(current).not.toBe(previous);
    expect(current).toHaveAccessibleDescription('将清空本次出生资料。确认后无法撤销。');
    expect(within(current).getByRole('button', { name: '取消' })).toHaveFocus();
    act(() => { vi.advanceTimersByTime(200); });
    expect(current).toBeInTheDocument();
    expect(current).toHaveAttribute('open');
    fireEvent.click(within(current).getByRole('button', { name: '取消' }));
    act(() => { vi.advanceTimersByTime(280); });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '年' })).toHaveValue('1991');
    expect(client.compareBirth).toHaveBeenCalledOnce();
  });
});
