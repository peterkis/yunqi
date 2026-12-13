import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation, useNavigate } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '../../../../test/prepare-session-pages';
import { AppRoutes } from '../../../../app/AppRoutes';
import { createBirthComparisonDto, createClientStub } from '../../../../test/learning-fixtures';
import { createTestWrapper } from '../../../../test/test-utils';

function HistoryControls() {
  const navigate = useNavigate();
  const location = useLocation();
  return <div role="group" aria-label="测试历史">
    <button onClick={() => navigate(-1)}>历史后退</button>
    <button onClick={() => navigate(1)}>历史前进</button>
    <output aria-label="测试历史键">{location.key}</output>
  </div>;
}

function response(label: string) {
  const original = createBirthComparisonDto();
  const candidate = original.candidates[0];
  // The two responses deliberately share passage IDs, as real classical
  // passages can recur across different birth submissions.
  return { ...original, candidates: [{ ...candidate, learning: { ...candidate.learning,
    annualPassages: candidate.learning.annualPassages.map(passage => ({ ...passage, section: `${label}年度摘句` })),
    currentPassages: candidate.learning.currentPassages.map(passage => ({ ...passage, section: `${label}阶段摘句` })),
  } }] };
}

async function confirmDate(user: ReturnType<typeof userEvent.setup>, date: string) {
  const form = screen.getByRole('form', { name: '出生运气输入' });
  const input = within(form);
  fireEvent.click(input.getByRole('radio', { name: '按出生年份' }));
  const values = date.split('-');
  ['年', '月', '日'].forEach((label, index) => {
    fireEvent.change(input.getByLabelText(label), { target: { value: values[index] } });
  });
  await waitFor(() => expect(form.querySelector('[data-preview-date]')).toHaveAttribute('data-preview-date', date));
  await user.click(input.getByRole('button', { name: '确认并对照' }));
}

const readings = () => within(screen.getByRole('region', { name: '先天原文与释义' }));
const excerpts = () => within(screen.getByRole('region', { name: '先天原文线索' }));
function returnButton() {
  const header = document.querySelector<HTMLElement>('.panel-shell__drilldown > .ds-panel-header');
  expect(header).not.toBeNull();
  return within(header!).getByRole('button', { name: '返回' });
}

describe('birth response completion across history navigation', () => {
  it('resets a mounted old reading when replacement succeeds at the same history key', async () => {
    const user = userEvent.setup();
    let resolveReplacement!: (value: ReturnType<typeof createBirthComparisonDto>) => void;
    const client = createClientStub({ compareBirth: vi.fn()
      .mockResolvedValueOnce(response('旧资料'))
      .mockImplementationOnce(() => new Promise<ReturnType<typeof createBirthComparisonDto>>(resolve => { resolveReplacement = resolve; })) });
    render(<><AppRoutes /><HistoryControls /></>, { wrapper: createTestWrapper(client, '/yunqi/birth') });
    const history = within(screen.getByRole('group', { name: '测试历史' }));
    const back = history.getByRole('button', { name: '历史后退' });
    const forward = history.getByRole('button', { name: '历史前进' });

    await confirmDate(user, '1990-05-12');
    await screen.findByRole('region', { name: '出生与当前运气对照结果' });
    await user.click(excerpts().getByRole('link', { name: /读原文.*旧资料年度摘句/ }));
    expect(readings().getByRole('heading', { name: '旧资料年度摘句' })).toHaveFocus();
    const oldKey = history.getByLabelText('测试历史键').textContent;
    await user.click(returnButton());
    const summary = within(screen.getByRole('group', { name: '出生资料摘要' }));
    await user.click(summary.getByRole('button', { name: '修改' }));
    await confirmDate(user, '1991-06-01');
    await waitFor(() => expect(client.compareBirth).toHaveBeenCalledTimes(2));
    await user.click(back);
    expect(history.getByLabelText('测试历史键')).toHaveTextContent(oldKey!);
    expect(readings().getByRole('button', { name: '全年' })).toHaveAttribute('aria-pressed', 'true');
    expect(readings().getByRole('heading', { name: '旧资料年度摘句' })).toBeVisible();

    await act(async () => { resolveReplacement(response('新资料')); });
    expect(history.getByLabelText('测试历史键')).toHaveTextContent(oldKey!);
    expect(readings().getByRole('button', { name: '出生阶段' })).toHaveAttribute('aria-pressed', 'true');
    expect(readings().getByRole('heading', { name: '新资料阶段摘句' })).toBeVisible();
    expect(readings().queryByRole('heading', { name: '新资料年度摘句' })).not.toBeInTheDocument();
    expect(readings().queryByRole('heading', { name: '旧资料年度摘句' })).not.toBeInTheDocument();

    await user.click(returnButton());
    await user.click(excerpts().getByRole('link', { name: /读原文.*新资料年度摘句/ }));
    const newKey = history.getByLabelText('测试历史键').textContent;
    expect(newKey).not.toBe(oldKey);
    expect(readings().getByRole('heading', { name: '新资料年度摘句' })).toHaveFocus();
    await user.click(back);
    await user.click(back);
    expect(history.getByLabelText('测试历史键')).toHaveTextContent(oldKey!);
    expect(readings().getByRole('button', { name: '出生阶段' })).toHaveAttribute('aria-pressed', 'true');
    expect(readings().getByRole('heading', { name: '新资料阶段摘句' })).toBeVisible();
    await user.click(forward);
    await user.click(forward);
    expect(history.getByLabelText('测试历史键')).toHaveTextContent(newKey!);
    expect(readings().getByRole('heading', { name: '新资料年度摘句' })).toHaveFocus();
    expect(client.compareBirth).toHaveBeenNthCalledWith(2, { birthDate: '1991-06-01' });
    expect(client.compareBirth).toHaveBeenCalledTimes(2);
  });
});
