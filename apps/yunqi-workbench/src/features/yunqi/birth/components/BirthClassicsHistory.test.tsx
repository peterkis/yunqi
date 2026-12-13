import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useNavigate } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '../../../../test/prepare-session-pages';
import { AppRoutes } from '../../../../app/AppRoutes';
import { createBirthComparisonDto, createClientStub } from '../../../../test/learning-fixtures';
import { createTestWrapper } from '../../../../test/test-utils';

function HistoryControls() {
  const navigate = useNavigate();
  return <div role="group" aria-label="测试历史"><button onClick={() => navigate(-1)}>历史后退</button><button onClick={() => navigate(1)}>历史前进</button></div>;
}

function setup() {
  const original = createBirthComparisonDto();
  const candidate = original.candidates[0];
  const response = { ...original, candidates: [{ ...candidate, learning: { ...candidate.learning,
    annualPassages: candidate.learning.annualPassages.map(passage => ({ ...passage, section: '年度原文 A' })),
    currentPassages: candidate.learning.currentPassages.map(passage => ({ ...passage, section: '出生阶段原文 B' })),
  } }] };
  const client = createClientStub({ compareBirth: vi.fn().mockResolvedValue(response) });
  render(<><AppRoutes /><HistoryControls /></>, { wrapper: createTestWrapper(client, '/yunqi/birth') });
  const history = within(screen.getByRole('group', { name: '测试历史' }));
  return { user: userEvent.setup(), client,
    back: history.getByRole('button', { name: '历史后退' }), forward: history.getByRole('button', { name: '历史前进' }) };
}

async function submit(user: ReturnType<typeof userEvent.setup>, date = '1990-05-12') {
  // The edit sheet retains an inert result underneath. Query its real controls
  // inside the active form, rather than rescan that whole result for each digit.
  const form = screen.getByRole('form', { name: '出生运气输入' });
  const input = within(form);
  fireEvent.click(input.getByRole('radio', { name: '按出生年份' }));
  const values = date.split('-');
  ['年', '月', '日'].forEach((label, index) => {
    fireEvent.change(input.getByLabelText(label), { target: { value: values[index] } });
  });
  await waitFor(() => expect(form.querySelector('[data-preview-date]')).toHaveAttribute('data-preview-date', date));
  await user.click(input.getByRole('button', { name: '确认并对照' }));
  await screen.findByRole('region', { name: '出生与当前运气对照结果' });
}

const readings = () => within(screen.getByRole('region', { name: '先天原文与释义' }));
const excerpts = () => within(screen.getByRole('region', { name: '先天原文线索' }));
const summary = () => within(screen.getByRole('group', { name: '出生资料摘要' }));
function returnButton() {
  const header = document.querySelector<HTMLElement>('.panel-shell__drilldown > .ds-panel-header');
  expect(header).not.toBeNull();
  return within(header!).getByRole('button', { name: '返回' });
}

describe('birth classics history', () => {

  it.each(['clear', 'replace'] as const)('does not lend a new session excerpt to an old history entry after %s', async action => {
    const { user, client, back, forward } = setup();
    await submit(user);
    await user.click(excerpts().getByRole('link', { name: /读原文.*出生阶段原文 B/ }));
    await user.click(returnButton());
    if (action === 'clear') {
      await user.click(summary().getByRole('button', { name: '清空本次资料' }));
      const dialog = within(screen.getByRole('alertdialog', { name: '清空本次资料？' }));
      await user.click(dialog.getByRole('button', { name: '确认清空' }));
    } else {
      await user.click(summary().getByRole('button', { name: '修改' }));
    }
    await submit(user, '1991-06-01');
    await user.click(excerpts().getByRole('link', { name: /读原文.*年度原文 A/ }));
    expect(readings().getByRole('heading', { name: '年度原文 A' })).toHaveFocus();
    await user.click(back);
    await user.click(back);
    const restored = readings();
    expect(restored.getByRole('button', { name: '出生阶段' })).toHaveAttribute('aria-pressed', 'true');
    expect(restored.getByRole('heading', { name: '出生阶段原文 B' })).toBeVisible();
    expect(restored.queryByRole('heading', { name: '年度原文 A' })).not.toBeInTheDocument();
    await user.click(forward);
    await user.click(forward);
    expect(readings().getByRole('button', { name: '全年' })).toHaveAttribute('aria-pressed', 'true');
    expect(readings().getByRole('heading', { name: '年度原文 A' })).toHaveFocus();
    expect(client.compareBirth).toHaveBeenCalledTimes(2);
  });

  it('restores A and B independently after page return pushes a new parent entry', async () => {
    const { user, client, back, forward } = setup();
    await submit(user);
    const links = excerpts();
    const annual = links.getByRole('link', { name: /读原文.*年度原文 A/ });
    const period = links.getByRole('link', { name: /读原文.*出生阶段原文 B/ });
    await user.click(annual);
    expect(readings().getByRole('heading', { name: '年度原文 A' })).toHaveFocus();
    await user.click(returnButton());
    await user.click(period);
    expect(readings().getByRole('heading', { name: '出生阶段原文 B' })).toHaveFocus();
    await user.click(back);
    await user.click(back);
    const restoredA = readings();
    expect(restoredA.getByRole('button', { name: '全年' })).toHaveAttribute('aria-pressed', 'true');
    expect(restoredA.getByRole('heading', { name: '年度原文 A' })).toHaveFocus();
    await user.click(forward);
    await user.click(forward);
    const restoredB = readings();
    expect(restoredB.getByRole('button', { name: '出生阶段' })).toHaveAttribute('aria-pressed', 'true');
    expect(restoredB.getByRole('heading', { name: '出生阶段原文 B' })).toHaveFocus();
    expect(client.compareBirth).toHaveBeenCalledTimes(1);
  });

  it('remembers a range change made inside an all-readings history entry', async () => {
    const { user, back } = setup();
    await submit(user);
    await user.click(excerpts().getByRole('link', { name: '全部原文' }));
    const reading = readings();
    expect(reading.getByRole('button', { name: '出生阶段' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(reading.getByRole('button', { name: '全年' }));
    await user.click(returnButton());
    await user.click(back);
    const restored = readings();
    expect(restored.getByRole('button', { name: '全年' })).toHaveAttribute('aria-pressed', 'true');
    expect(restored.getByRole('heading', { name: '年度原文 A' })).toBeVisible();
  });

  it('keeps an edited scope on revisit without focusing or scrolling to the original excerpt', async () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    const scroll = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
    try {
      const { user, back } = setup();
      await submit(user);
      await user.click(excerpts().getByRole('link', { name: /读原文.*年度原文 A/ }));
      const reading = readings();
      expect(reading.getByRole('heading', { name: '年度原文 A' })).toHaveFocus();
      expect(scroll).toHaveBeenCalled();
      await user.click(reading.getByRole('button', { name: '出生阶段' }));
      await user.click(returnButton());
      scroll.mockClear();
      await user.click(back);
      const restored = readings();
      expect(restored.getByRole('button', { name: '出生阶段' })).toHaveAttribute('aria-pressed', 'true');
      expect(restored.getByRole('heading', { name: '出生阶段原文 B' })).toBeVisible();
      expect(restored.queryByRole('heading', { name: '年度原文 A' })).not.toBeInTheDocument();
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
      else delete (HTMLElement.prototype as { scrollIntoView?: HTMLElement['scrollIntoView'] }).scrollIntoView;
    }
  });

  it.each(['clear', 'replace'] as const)('discards old reading selections when the birth session is %s', async action => {
    const { user, client, back } = setup();
    await submit(user);
    await user.click(excerpts().getByRole('link', { name: /读原文.*年度原文 A/ }));
    await user.click(returnButton());
    if (action === 'clear') {
      await user.click(summary().getByRole('button', { name: '清空本次资料' }));
      const dialog = within(screen.getByRole('alertdialog', { name: '清空本次资料？' }));
      await user.click(dialog.getByRole('button', { name: '确认清空' }));
    } else {
      await user.click(summary().getByRole('button', { name: '修改' }));
    }
    await submit(user, '1991-06-01');
    await user.click(back);
    // The route may be revisited, but it must not restore a prior session's
    // candidate/passage selection onto the new comparison.
    const restored = readings();
    expect(restored.getByRole('button', { name: '出生阶段' })).toHaveAttribute('aria-pressed', 'true');
    expect(restored.getByRole('heading', { name: '出生阶段原文 B' })).toBeVisible();
    expect(client.compareBirth).toHaveBeenCalledTimes(2);
  });
});
