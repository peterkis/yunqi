import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAssessmentDto, createClientStub, createLearningDto, createQuestionnaireDto } from '../../../test/learning-fixtures';
import { createTestWrapper } from '../../../test/test-utils';
import { mapConstitutionContext, mapQuestionnaire } from '../presentation/map-constitution';
import { mapLearning } from '../../yunqi/presentation/map-learning';
import { ConstitutionForm, ANSWER_HOLD_MS } from './ConstitutionForm';
import { answerByKey } from '../../../test/constitution-input';
import { registerOutgoingPlayback } from '../../../lib/outgoing-view-transition';

function renderForm(client = createClientStub()) {
  const questionnaire = mapQuestionnaire(createQuestionnaireDto());
  return { ...render(<ConstitutionForm questionnaire={questionnaire} />, { wrapper: createTestWrapper(client, '/yunqi/constitution') }), client, questionnaire };
}

async function complete(user: ReturnType<typeof userEvent.setup>, sex = '男') {
  await user.click(screen.getByRole('radio', { name: sex + '性量表' }));
  for (let index = 1; index <= 8; index += 1) {
    expect(screen.getByRole('img', { name: new RegExp(`当前第 ${index} 题`) })).toBeVisible();
    await answerByKey(user, String((index - 1) % 5 + 1));
  }
  expect(screen.queryByRole('button', { name: '查看结果' })).not.toBeInTheDocument();
}

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime }); vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true }))); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.removeItem('yunqi-motion'); Reflect.deleteProperty(HTMLElement.prototype, 'animate'); });

describe('ConstitutionForm', () => {
  it('keeps live prompt sizing for the active edition and updates it when the questionnaire changes', () => {
    const { rerender, questionnaire } = renderForm();
    const prompts = () => Array.from(document.querySelectorAll<HTMLElement>('.constitution-prompt-slot [data-prompt]'));
    fireEvent.click(screen.getByRole('radio', { name: '女性量表' }));
    const initial = prompts();
    expect(initial.map(node => node.dataset.prompt)).toEqual(
      questionnaire.questions.filter(item => item.sex !== 'male').map(item => item.text));
    fireEvent.keyDown(screen.getByRole('heading', { name: '测试问题 1？' }), { key: '1' });
    act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    expect(screen.getByRole('heading', { name: '测试问题 2？' })).toHaveFocus();
    expect(prompts().every((node, index) => node === initial[index])).toBe(true);
    const revised = { ...questionnaire, version: 'test-2', questions: questionnaire.questions.map(
      item => item.id === 'q8f' ? { ...item, text: '新版量表中的较长女性适用测试问题？' } : item) };
    rerender(<ConstitutionForm questionnaire={revised} />);
    expect(prompts().at(-1)).toHaveAttribute('data-prompt', '新版量表中的较长女性适用测试问题？');
    expect(screen.getByRole('img', { name: '已答 1 / 8 题，当前第 2 题' })).toBeVisible();
  });

  it.each(['full', 'reduced', 'off'])('keeps one accessible question and progress when immediately reopening after destruction in %s', (level) => {
    vi.stubGlobal('CSS', { supports: () => true });
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    localStorage.setItem('yunqi-motion', level);
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: vi.fn() });
    renderForm();
    document.querySelector<HTMLElement>('.theme-root')!.style.setProperty('--motion-fast', '120ms');
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    fireEvent.keyDown(screen.getByRole('heading', { name: '测试问题 1？' }), { key: '1' });
    act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    fireEvent.click(screen.getByRole('button', { name: '结束并销毁' }));
    fireEvent.click(screen.getByRole('button', { name: '确认销毁' }));
    expect(document.querySelector('.constitution-destroy-ghost')).toBeNull();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '男性量表' })).toHaveFocus();
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    expect(screen.getAllByRole('heading', { name: /测试问题 \d+？/ })).toHaveLength(1);
    expect(screen.getAllByRole('img', { name: /当前第 .* 题/ })).toHaveLength(1);
    expect(screen.getByRole('img', { name: /当前第 1 题/ })).toHaveTextContent('已答 0 / 8');
    expect(screen.getByRole('form').querySelectorAll('.constitution-position')).toHaveLength(1);
    expect(screen.getByRole('progressbar', { name: '量表作答进度' })).toHaveValue(0);
  });

  it.each(['full', 'reduced', 'off'])('confirms immediately and keeps the first keyboard choice for 140ms in %s', (level) => {
    vi.stubGlobal('CSS', { supports: () => true });
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    localStorage.setItem('yunqi-motion', level);
    renderForm();
    expect(document.querySelector('.theme-root')).toHaveAttribute('data-motion', level);
    expect(ANSWER_HOLD_MS).toBe(140);
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    const heading = screen.getByRole('heading', { name: '测试问题 1？' });
    fireEvent.keyDown(heading, { key: '1' });
    expect(screen.getByRole('radio', { name: '1 没有（根本不）' })).toBeChecked();
    expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-disabled', 'true');
    act(() => { vi.advanceTimersByTime(139); });
    expect(heading).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 3 })).toEqual([heading]);
    expect(screen.getAllByRole('img', { name: /当前第 .* 题/ })).toHaveLength(1);
    fireEvent.keyDown(heading, { key: '5' });
    expect(screen.getByRole('radio', { name: '1 没有（根本不）' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '5 总是（非常）' })).not.toBeChecked();
    expect(heading).toBeVisible();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByRole('heading', { name: '测试问题 2？' })).toHaveFocus();
    expect(heading).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
    expect(screen.getAllByRole('img', { name: /当前第 .* 题/ })).toHaveLength(1);
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1);
    expect(screen.getByRole('radiogroup')).not.toHaveAttribute('aria-disabled');
    expect(document.querySelector('.constitution-question-screen')).toHaveAttribute('data-direction', 'forward');
    const ribbon = screen.getByRole('progressbar', { name: '量表作答进度' });
    expect(ribbon).toHaveValue(1);
    expect(ribbon).toHaveAttribute('max', '8');
    fireEvent.click(screen.getByRole('radio', { name: /^2 / }));
    expect(ribbon).toHaveValue(2);
    expect(screen.getByRole('radio', { name: /^2 / })).toBeChecked();
    act(() => { vi.advanceTimersByTime(139); });
    fireEvent.keyDown(screen.getByRole('heading', { name: '测试问题 2？' }), { key: '5' });
    expect(screen.getByRole('radio', { name: /^2 / })).toBeChecked();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByRole('heading', { name: '测试问题 3？' })).toHaveFocus();
  });

  it('measures the magnetic backdrop only on the first question and waits for fresh mouse movement on the second', () => {
    renderForm();
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    const group = screen.getByRole('radiogroup');
    const first = within(group).getByRole('radio', { name: /^1 / });
    const firstOffset = vi.spyOn(first, 'offsetTop', 'get').mockReturnValue(24);
    const move = (target: HTMLElement, x: number, pointerType = 'mouse') =>
      fireEvent.pointerMove(target, { clientX: x, clientY: 80, pointerType });

    move(first, 20, 'touch');
    expect(firstOffset).not.toHaveBeenCalled();
    move(first, 20);
    expect(first).toHaveAttribute('data-pointer-hovered');
    expect(group.querySelector('.constitution-answer-backdrop')).toHaveStyle({ '--constitution-answer-backdrop-top': '24px' });
    fireEvent.pointerCancel(first);
    expect(first).not.toHaveAttribute('data-pointer-hovered');
    fireEvent.click(first);
    move(first, 24);
    expect(fireEvent.pointerDown(first, { cancelable: true })).toBe(false);
    act(() => { vi.advanceTimersByTime(140); });
    const next = within(group).getByRole('radio', { name: /^1 / });
    const nextOffset = vi.spyOn(next, 'offsetTop', 'get');
    move(next, 26);
    expect(next).not.toHaveAttribute('data-pointer-hovered');
    move(next, 28);
    expect(next).toHaveAttribute('data-pointer-hovered');
    expect(nextOffset).not.toHaveBeenCalled();
    expect(group.querySelector('.constitution-answer-backdrop')).toBeNull();
    fireEvent.pointerLeave(group);
    expect(next).not.toHaveAttribute('data-pointer-hovered');
  });

  it.each(['slide-fade', 'theme'])('a first answer interrupts an edition entrance but preserves other playback (%s)', (scope) => {
    renderForm();
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    const skipTransition = vi.fn();
    const release = registerOutgoingPlayback({ isPlaying: true, skipTransition });
    document.documentElement.dataset.viewTransition = scope;
    try {
      fireEvent.click(screen.getByRole('radio', { name: /^2 / }));
      expect(skipTransition).toHaveBeenCalledTimes(scope === 'slide-fade' ? 1 : 0);
      act(() => { vi.advanceTimersByTime(140); });
      expect(screen.getByRole('heading', { name: '测试问题 2？' })).toHaveFocus();
    } finally {
      release();
      delete document.documentElement.dataset.viewTransition;
    }
  });

  it('animates the prompt when returning to the first question and cancels it on advancing', () => {
    vi.stubGlobal('CSS', { supports: () => true });
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    localStorage.setItem('yunqi-motion', 'full');
    const titles: HTMLElement[] = [];
    const cancel = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value(this: HTMLElement) {
      if (this.matches('.constitution-question-title, .constitution-question-number')) titles.push(this);
      return { cancel };
    } });
    renderForm();
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    fireEvent.click(screen.getByRole('radio', { name: /^1 / }));
    act(() => { vi.advanceTimersByTime(140); });
    expect(titles).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: '上一题' }));
    expect(titles.map(node => node.textContent)).toEqual(['第 1 / 8 题', '测试问题 1？']);
    fireEvent.click(screen.getByRole('radio', { name: /^3 / }));
    act(() => { vi.advanceTimersByTime(140); });
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(titles).toHaveLength(2);
    expect(screen.getByRole('heading', { name: '测试问题 2？' })).toHaveFocus();
  });

  it.each(['ArrowLeft', 'Backspace'])('returns with %s from the question or an option, cancels the hold and keeps the answer', (key) => {
    renderForm();
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    fireEvent.keyDown(screen.getByRole('heading', { name: '测试问题 1？' }), { key: '4' });
    act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    fireEvent.click(screen.getByRole('radio', { name: '2 很少（有一点）' }));
    fireEvent.keyDown(screen.getByRole('radio', { name: '2 很少（有一点）' }), { key });
    expect(screen.getByRole('heading', { name: '测试问题 1？' })).toHaveFocus();
    expect(document.querySelector('.constitution-question-screen')).toHaveAttribute('data-direction', 'backward');
    expect(screen.getByRole('radio', { name: '4 经常（相当）' })).toBeChecked();
    act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    expect(screen.getByRole('heading', { name: '测试问题 1？' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('heading', { name: '测试问题 1？' }), { key });
    expect(screen.getByRole('heading', { name: '测试问题 1？' })).toBeVisible();
  });

  it('leaves editable targets, modified shortcuts, repeated keys and prevented events untouched', () => {
    renderForm();
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    fireEvent.keyDown(screen.getByRole('heading', { name: '测试问题 1？' }), { key: '1' });
    act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    const screenElement = document.querySelector('.constitution-question-screen')!;
    for (const element of [document.createElement('input'), document.createElement('textarea'), document.createElement('select'), document.createElement('div'), document.createElement('div')]) {
      if (element.tagName === 'DIV') element.setAttribute('contenteditable', 'true');
      screenElement.append(element);
      element.focus();
      for (const key of ['ArrowLeft', 'Backspace', '3']) expect(fireEvent.keyDown(element, { key })).toBe(true);
      expect(screen.getByRole('heading', { name: '测试问题 2？' })).toBeVisible();
      element.remove();
    }
    const heading = screen.getByRole('heading', { name: '测试问题 2？' });
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey', 'repeat']) {
      expect(fireEvent.keyDown(heading, { key: 'ArrowLeft', [modifier]: true })).toBe(true);
      expect(fireEvent.keyDown(heading, { key: 'Backspace', [modifier]: true })).toBe(true);
    }
    expect(heading).toBeVisible();
    expect(screen.getByRole('img', { name: /已答 1/ })).toBeVisible();
  });

  it('cancels with Escape or button and returns directly to the edition selector after confirmed destruction', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await user.click(screen.getByRole('radio', { name: '男性量表' }));
    await answerByKey(user, '3');
    for (const cancel of ['Escape', 'button']) {
      await user.click(screen.getByRole('button', { name: '结束并销毁' }));
      expect(screen.getByRole('button', { name: '取消' })).toHaveFocus();
      fireEvent.submit(screen.getByRole('form'));
      if (cancel === 'Escape') await user.keyboard('{Escape}');
      else await user.click(screen.getByRole('button', { name: '取消' }));
      expect(screen.getByRole('button', { name: '结束并销毁' })).toHaveFocus();
      expect(screen.getByRole('img', { name: /已答 1/ })).toBeVisible();
    }
    await user.click(screen.getByRole('button', { name: '结束并销毁' }));
    await user.click(screen.getByRole('button', { name: '确认销毁' }));
    expect(screen.getByRole('radio', { name: '男性量表' })).toHaveFocus();
    expect(screen.getByRole('radio', { name: '男性量表' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: '女性量表' })).not.toBeChecked();
    expect(screen.queryByText('答卷已销毁')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each(['结束并销毁', '更换'])('accepts a final answer in one click while %s confirmation is open', async (trigger) => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { client } = renderForm();
    await user.click(screen.getByRole('radio', { name: '男性量表' }));
    for (let i = 0; i < 7; i++) await answerByKey(user, '1');
    await user.click(screen.getByRole('button', { name: trigger }));
    const option = screen.getByRole('radio', { name: '3 有时（有些）' });
    await user.click(option);
    expect(option).toBeChecked();
    expect(option).toHaveFocus();
    expect(screen.queryByRole('button', { name: '确认销毁' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog', { name: /更换将清空/ })).not.toBeInTheDocument();
    expect(client.assessConstitution).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    await screen.findByRole('region', { name: '体质测评结果' });
    expect(client.assessConstitution).toHaveBeenCalledTimes(1);
    expect(client.assessConstitution).toHaveBeenCalledWith(expect.objectContaining({ answers: expect.objectContaining({ q8m: 3 }) }));
  });

  it('keeps the source citation on entry and only the snapshot disclosure in the result', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const dto = { ...createAssessmentDto(), sex: 'female' as const };
    const client = createClientStub({ assessConstitution: vi.fn().mockResolvedValue(dto) });
    const questionnaire = mapQuestionnaire(createQuestionnaireDto());
    render(<ConstitutionForm questionnaire={questionnaire} context={mapConstitutionContext(mapLearning(createLearningDto()))} />,
      { wrapper: createTestWrapper(client, '/yunqi/constitution') });
    const summaries = () => [...document.querySelectorAll('.constitution-notes > details > summary')].map((summary) => summary.textContent);
    expect(summaries()).toEqual(['量表来源与适用说明', '本次对照快照与候选区间']);
    await user.click(screen.getByText('本次对照快照与候选区间'));
    expect(screen.getByText('尚未填写先天对照，暂无出生候选区间。')).toBeVisible();
    await user.click(screen.getByText('量表来源与适用说明'));
    const source = document.querySelector('.constitution-source')!;
    expect([...source.querySelectorAll('p')].map(paragraph => paragraph.textContent?.replaceAll('\u202f', ' '))).toEqual([
      `${questionnaire.title} · ${questionnaire.version}`, questionnaire.sourceNote,
    ]);
    for (const instruction of questionnaire.instructions) expect(within(source as HTMLElement).queryByText(instruction)).not.toBeInTheDocument();
    const citation = within(source as HTMLElement).getByTitle(`${questionnaire.standard} · ${questionnaire.title}`);
    expect(citation).toHaveTextContent(questionnaire.standard);
    expect(citation).not.toHaveAttribute('href');
    expect(source.querySelector('a, [role="link"]')).toBeNull();
    await complete(user, '女');
    const result = await screen.findByRole('region', { name: '体质测评结果' });
    expect(summaries()).toEqual(['本次对照快照与候选区间']);
    expect(within(result).queryByText(questionnaire.sourceNote, { exact: true })).not.toBeInTheDocument();
    expect(within(result).queryByText(questionnaire.standard, { exact: true })).not.toBeInTheDocument();
    expect(within(result).queryByText(`女性版 · ${dto.questionnaireId} · ${dto.version}`)).not.toBeInTheDocument();
    for (const instruction of questionnaire.instructions) expect(within(result).queryByText(instruction)).not.toBeInTheDocument();
  });

  it('alternates the nine dimensions with the question ribbon and counts shared answers once', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await user.click(screen.getByRole('radio', { name: '男性量表' }));
    const context = screen.getByRole('complementary', { name: '本次测评对照背景' });
    const toggle = screen.getByRole('button', { name: '体质维度作答进度' });
    const ribbon = () => screen.getByRole('progressbar', { name: '量表作答进度' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(ribbon()).toHaveValue(0);
    await user.click(toggle);
    expect(screen.queryByRole('progressbar', { name: '量表作答进度' })).not.toBeInTheDocument();
    screen.getByRole('heading', { name: '测试问题 1？' }).focus();
    const progress = within(context).getByRole('list', { name: '九种体质作答进度' });
    expect(within(progress).getAllByRole('listitem')).toHaveLength(9);
    const current = () => [...progress.querySelectorAll('[data-current="true"] .constitution-dimension-name')].map((node) => node.textContent);
    expect(current()).toEqual(['平和', '气虚']);
    const options = screen.getByRole('radiogroup', { name: '测试问题 1？' });
    expect(options).toHaveAccessibleDescription('请患者根据近一年的体验和感觉作答 数字键 1–5\u202f·\u202f← 上一题');
    expect(document.querySelector('.constitution-question-header')).toHaveTextContent('第 1 / 8 题');
    await answerByKey(user, '1');
    expect(current()).toEqual(['平和', '阳虚']);
    expect(within(progress).getByRole('img', { name: '平和质：1/2，当前题所属维度' })).toHaveStyle({ '--constitution-progress': '50%' });
    expect(within(progress).getByRole('img', { name: '气虚质：1/2' })).toHaveStyle({ '--constitution-progress': '50%' });
    await answerByKey(user, '2');
    expect(within(context).getByRole('img', { name: '已答 2 / 8 题，当前第 3 题' })).toHaveTextContent('已答 2 / 8');
    expect(within(progress).getByRole('img', { name: '平和质：2/2，全部答完' }).closest('[role="listitem"]')).toHaveTextContent('✓');
    await user.click(screen.getByRole('button', { name: '上一题' }));
    expect(current()).toEqual(['平和', '阳虚']);
    expect(within(context).getByRole('img', { name: '已答 2 / 8 题，当前第 2 题' })).toBeVisible();
    expect(screen.queryByRole('progressbar', { name: '量表作答进度' })).not.toBeInTheDocument();
    await user.click(toggle);
    expect(ribbon()).toHaveValue(2);
    expect(screen.getByText('25%')).toBeVisible();
    screen.getByRole('heading', { name: '测试问题 2？' }).focus();
    await answerByKey(user, '4');
    expect(ribbon()).toHaveValue(2);
    const notes = document.querySelector('.constitution-notes')!;
    expect(within(notes as HTMLElement).getByText('量表来源与适用说明')).toBeVisible();
  });

  it('keeps the destroy action beside Previous while answering and in the shell with the result', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    const destroy = () => screen.queryAllByRole('button', { name: '结束并销毁' });
    expect(destroy()).toHaveLength(0);
    expect(document.querySelector('footer.constitution-session-footer')).toHaveTextContent('答卷仅存本次会话，不入库 · 结束即销毁');
    await user.click(screen.getByRole('radio', { name: '男性量表' }));
    expect(document.querySelector('.constitution-session-footer')).not.toBeInTheDocument();
    expect(destroy()).toHaveLength(1);
    expect(destroy()[0].closest('.constitution-actions')).toContainElement(screen.getByRole('button', { name: '上一题' }));
    expect(screen.getByRole('button', { name: '体质维度作答进度' })).toBeVisible();
    expect(screen.getByRole('button', { name: '更换' })).toBeVisible();
    await answerByKey(user, '1');
    expect(destroy()).toHaveLength(1);
    expect(destroy()[0]).toHaveClass('ds-button--secondary');
    await user.click(destroy()[0]);
    await user.click(screen.getByRole('button', { name: '确认销毁' }));
    expect(destroy()).toHaveLength(0);
    expect(screen.getByRole('radiogroup', { name: '量表所用性别' })).toBeVisible();
    await complete(user);
    expect(destroy()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '查看结果' })).not.toBeInTheDocument();
    await screen.findByRole('region', { name: '体质测评结果' });
    expect(screen.queryByRole('button', { name: '更换' })).not.toBeInTheDocument();
    expect(document.querySelector('.constitution-sex-summary')).toBeNull();
    expect(destroy()).toHaveLength(1);
    const actions = document.querySelector('.panel-shell__actions')!;
    const edit = within(actions as HTMLElement).getByRole('button', { name: '核对作答' });
    expect(within(actions as HTMLElement).getAllByRole('button')).toEqual([edit, destroy()[0]]);
    expect(edit).toHaveTextContent('核对作答');
    expect(edit).toHaveAccessibleName('核对作答');
    expect(edit).toHaveClass('ds-button--text');
    expect(document.querySelector('.panel-shell__content + .panel-shell__actions + .panel-shell__footer')).not.toBeNull();
    const tabs = screen.getByRole('navigation', { name: '工作台导航' });
    expect(within(tabs).getByRole('link', { name: '体质量表' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('region', { name: '页面导航' })).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAccessibleName('体质测评结果');
    expect(document.title).toBe('体质测评结果 · 运气通');
    await user.click(edit);
    await user.click(within(screen.getByRole('list', { name: '已作答题目' })).getByRole('button', { name: /^第 8 题/ }));
    expect(screen.queryByRole('region', { name: '体质测评结果' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '工作台导航' })).toBeVisible();
    await user.keyboard('4');
    await user.click(screen.getByRole('button', { name: '保存并重新计分' }));
    await screen.findByRole('region', { name: '体质测评结果' });
    await user.click(destroy()[0]);
    await user.click(screen.getByRole('button', { name: '确认销毁' }));
    await user.click(screen.getByRole('radio', { name: '女性量表' }));
    expect(destroy()).toHaveLength(1);
    expect(screen.queryByRole('region', { name: '体质测评结果' })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: /已答 0/ })).toBeVisible();
  });

  it('starts unanswered, blocks partial scoring and completes a keyboard session with automatic scoring', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { client, questionnaire } = renderForm();
    expect(screen.getAllByRole('radio', { checked: false })).toHaveLength(2);
    fireEvent.submit(screen.getByRole('form'));
    expect(screen.getByRole('alert')).toHaveTextContent('请先选择量表所用性别');
    expect(screen.getByRole('group', { name: '选择量表所用性别以开始作答' })).toHaveFocus();
    await user.click(screen.getByRole('radio', { name: '男性量表' }));
    expect(screen.getByRole('img', { name: /已答 0 \/ 8/ })).toBeVisible();
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1);
    expect(screen.getAllByRole('radio', { checked: false })).toHaveLength(5);
    expect(screen.queryByRole('radiogroup', { name: '量表所用性别' })).not.toBeInTheDocument();
    expect(screen.getByText('男性版', { exact: true })).toBeVisible();
    expect(screen.getByRole('button', { name: '上一题' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '查看结果' })).not.toBeInTheDocument();
    fireEvent.submit(screen.getByRole('form'));
    expect(screen.getByRole('alert')).toHaveTextContent('还有 8 题未作答');
    expect(client.assessConstitution).not.toHaveBeenCalled();
    for (let index = 1; index <= 8; index += 1) {
      expect(screen.getByRole('img', { name: new RegExp(`当前第 ${index} 题`) })).toBeVisible();
      await answerByKey(user, String((index - 1) % 5 + 1));
    }
    expect(screen.queryByRole('button', { name: '查看结果' })).not.toBeInTheDocument();
    const result = await screen.findByRole('region', { name: '体质测评结果' });
    expect(within(result).getByRole('heading', { name: '平和质' })).toHaveFocus();
    expect(within(result).getAllByRole('img')).toHaveLength(9);
    expect(within(result).getByRole('region', { name: '与运气互参' })).toHaveTextContent('未填写');
    expect(client.assessConstitution).toHaveBeenCalledExactlyOnceWith({ questionnaireId: questionnaire.id, sex: 'male', answers: { q1: 1, q2: 2, q3: 3, q4: 4, q5: 5, q6: 1, q7: 2, q8m: 3 } });
    expect(screen.queryByRole('button', { name: '更换' })).not.toBeInTheDocument();
    expect(within(result).queryByText(questionnaire.sourceNote, { exact: true })).not.toBeInTheDocument();
    expect(within(result).queryByText(/test-1/)).not.toBeInTheDocument();
    expect(within(result).queryByTitle(`${questionnaire.standard} · ${questionnaire.title}`)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '核对作答' }));
    const answerList = () => within(screen.getByRole('list', { name: '已作答题目' }));
    await user.click(answerList().getByRole('button', { name: /^第 8 题/ }));
    expect(screen.queryByRole('region', { name: '体质测评结果' })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '3 有时（有些）' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: '返回' }));
    await user.click(answerList().getByRole('button', { name: /^第 7 题/ }));
    expect(screen.getByRole('radio', { name: '2 很少（有一点）' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: '取消修改' }));
    expect(await screen.findByRole('region', { name: '体质测评结果' })).toBeVisible();
    expect(client.assessConstitution).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: '结束并销毁' }));
    await user.click(screen.getByRole('button', { name: '确认销毁' }));
    expect(screen.getByRole('radio', { name: '男性量表' })).not.toBeChecked();
    expect(screen.getByRole('radiogroup', { name: '量表所用性别' })).toBeVisible();
  });

  it('reviews a completed item, preserves answers on cancel or error, then rescores exactly one correction', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const client = createClientStub({ assessConstitution: vi.fn().mockResolvedValueOnce(createAssessmentDto())
      .mockRejectedValueOnce(new Error('private failure')).mockRejectedValueOnce(new Error('retryable')).mockResolvedValueOnce(createAssessmentDto()) });
    renderForm(client);
    await complete(user);
    await screen.findByRole('region', { name: '体质测评结果' });
    async function openFourth() {
      await user.click(screen.getByRole('button', { name: '核对作答' }));
      const list = screen.getByRole('list', { name: '已作答题目' });
      expect(within(list).getAllByRole('button')).toHaveLength(8);
      await user.click(within(list).getByRole('button', { name: /第 4 题.*经常/ }));
      expect(screen.getByRole('heading', { name: '测试问题 4？' })).toHaveFocus();
      expect(screen.getByRole('radio', { name: /^4 / })).toBeChecked();
      await user.keyboard('2');
    }
    await openFourth();
    await user.click(screen.getByRole('button', { name: '取消修改' }));
    expect(client.assessConstitution).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '核对作答' })).toHaveFocus();
    await openFourth();
    await user.click(screen.getByRole('button', { name: '保存并重新计分' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('原答卷和结果已保留');
    expect(screen.getByRole('radio', { name: /^2 / })).toBeChecked();
    await user.click(screen.getByRole('button', { name: '取消修改' }));
    await openFourth();
    await user.click(screen.getByRole('button', { name: '保存并重新计分' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('重新计分失败');
    await user.click(screen.getByRole('button', { name: '保存并重新计分' }));
    expect(await screen.findByRole('region', { name: '体质测评结果' })).toBeVisible();
    expect(screen.getByRole('region', { name: '体质测评结果' })).toHaveAttribute('data-reveal', 'false');
    const initial = vi.mocked(client.assessConstitution).mock.calls[0][0];
    expect(client.assessConstitution).toHaveBeenLastCalledWith({ ...initial, answers: { ...initial.answers, q4: 2 } });
    expect(client.assessConstitution).toHaveBeenCalledTimes(4);
    await user.click(screen.getByRole('button', { name: '核对作答' }));
    expect(screen.getByRole('button', { name: /第 4 题.*很少/ })).toBeVisible();
  });

  it('uses focus-only arrows and explicit Space, Enter or digits to answer', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await user.click(screen.getByRole('radio', { name: '男性量表' }));
    await user.tab();
    expect(screen.getByRole('radio', { name: '1 没有（根本不）' })).toHaveFocus();
    await user.keyboard('{ArrowDown}{End}{Home}{ArrowUp}');
    expect(screen.getByRole('radio', { name: '5 总是（非常）' })).toHaveFocus();
    expect(screen.getByRole('img', { name: /当前第 1 题/ })).toBeVisible();
    expect(screen.getByRole('img', { name: /已答 0/ })).toBeVisible();
    expect(within(screen.getByRole('radiogroup')).getAllByRole('radio', { checked: false })).toHaveLength(5);
    await answerByKey(user, ' ');
    expect(screen.getByRole('img', { name: /当前第 2 题/ })).toBeVisible();
    await user.tab();
    await answerByKey(user, '{Enter}');
    expect(screen.getByRole('img', { name: /当前第 3 题/ })).toBeVisible();
    await user.keyboard('{Control>}3{/Control}{Alt>}3{/Alt}{Meta>}3{/Meta}{Shift>}3{/Shift}x');
    expect(screen.getByRole('img', { name: /当前第 3 题/ })).toBeVisible();
    fireEvent.keyDown(screen.getByRole('heading', { name: '测试问题 3？' }), { key: '1', repeat: true });
    expect(screen.getByRole('img', { name: /当前第 3 题/ })).toBeVisible();
    await answerByKey(user, '4');
    expect(screen.getByRole('img', { name: /当前第 4 题/ })).toBeVisible();
  });

  it('blocks clicks during confirmation and cancels advancement on previous, sex change and unmount', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    const { unmount, client } = renderForm();
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    fireEvent.click(screen.getByRole('radio', { name: '3 有时（有些）' }));
    act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS - 1); });
    fireEvent.click(screen.getByRole('radio', { name: '5 总是（非常）' }));
    expect(screen.getByRole('radio', { name: '3 有时（有些）' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '5 总是（非常）' })).not.toBeChecked();
    expect(screen.getByRole('img', { name: /当前第 1 题/ })).toBeVisible();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByRole('img', { name: /当前第 2 题/ })).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: '1 没有（根本不）' }));
    fireEvent.click(screen.getByRole('button', { name: '上一题' }));
    act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    expect(screen.getByRole('img', { name: /当前第 1 题/ })).toBeVisible();
    expect(screen.getByRole('radio', { name: '3 有时（有些）' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: '3 有时（有些）' }));
    fireEvent.click(screen.getByRole('button', { name: '更换' }));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    fireEvent.click(screen.getByRole('radio', { name: '女性量表' }));
    act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    expect(screen.getByRole('img', { name: /已答 0/ })).toBeVisible();
    expect(screen.getByRole('img', { name: /当前第 1 题/ })).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: '1 没有（根本不）' }));
    unmount();
    // Query's gcTime:0 also queues a cleanup; only the advance timer must be gone.
    act(() => { vi.advanceTimersByTime(0); });
    expect(vi.getTimerCount()).toBe(0);
    expect(client.assessConstitution).not.toHaveBeenCalled();
  });

  it('preserves disclosure focus moved between the answer timer and question commit', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    renderForm();
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    const heading = screen.getByRole('heading', { name: '测试问题 1？' });
    const choice = screen.getByRole('radio', { name: '3 有时（有些）' });
    const source = document.querySelector<HTMLElement>('.constitution-source > summary')!;
    expect(screen.getByRole('form')).not.toContainElement(source);
    choice.focus();
    fireEvent.click(choice);
    expect(choice).toHaveFocus();

    act(() => {
      vi.advanceTimersByTime(ANSWER_HOLD_MS);
      // The timer sampled the answer; the next question has not committed yet.
      expect(heading).toBeInTheDocument();
      source.focus();
      expect(source).toHaveFocus();
    });

    expect(screen.getByRole('img', { name: /当前第 2 题/ })).toBeVisible();
    expect(source).toHaveFocus();
  });

  it('focuses the next question when focus remains in the form through the answer timer commit', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    renderForm();
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    const heading = screen.getByRole('heading', { name: '测试问题 1？' });
    const choice = screen.getByRole('radio', { name: '3 有时（有些）' });
    choice.focus();
    fireEvent.click(choice);

    act(() => {
      vi.advanceTimersByTime(ANSWER_HOLD_MS);
      expect(heading).toBeInTheDocument();
      expect(choice).toHaveFocus();
    });

    expect(screen.getByRole('img', { name: /当前第 2 题/ })).toBeVisible();
    expect(screen.getByRole('heading', { name: '测试问题 2？' })).toHaveFocus();
  });

  it('does not pull focus back to the next question when focus left the form during confirmation', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    renderForm();
    const outside = document.createElement('button');
    document.body.append(outside);
    fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
    fireEvent.click(screen.getByRole('radio', { name: '3 有时（有些）' }));
    act(() => { outside.focus(); vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    expect(screen.getByRole('img', { name: /当前第 2 题/ })).toBeVisible();
    expect(outside).toHaveFocus();
    screen.getByRole('radio', { name: '3 有时（有些）' }).focus();
    fireEvent.click(screen.getByRole('radio', { name: '3 有时（有些）' }));
    act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    expect(screen.getByRole('img', { name: /当前第 3 题/ })).toBeVisible();
    expect(document.querySelector('.constitution-question-title')).toHaveFocus();
    for (let index = 3; index <= 8; index += 1) {
      fireEvent.keyDown(document.querySelector('.constitution-question-title')!, { key: '1' });
      if (index === 8) outside.focus();
      act(() => { vi.advanceTimersByTime(ANSWER_HOLD_MS); });
    }
    await screen.findByRole('region', { name: '体质测评结果' });
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it('clears answers on an in-progress sex change and sends only the applicable item after correction', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { client } = renderForm();
    await user.click(screen.getByRole('radio', { name: '男性量表' }));
    for (let index = 0; index < 7; index += 1) await answerByKey(user, String(index % 5 + 1));
    await user.keyboard('3');
    expect(screen.getByRole('radio', { name: '3 有时（有些）' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: '更换' }));
    expect(screen.getByRole('alertdialog', { name: '更换将清空已作答的 8 题' })).toBeVisible();
    expect(screen.queryByRole('region', { name: '体质测评结果' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '确认' }));
    expect(client.assessConstitution).not.toHaveBeenCalled();
    expect(screen.queryByRole('img', { name: /已答/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '女性量表' }));
    expect(screen.queryByRole('region', { name: '体质测评结果' })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: /已答 0/ })).toBeVisible();
    expect(within(screen.getByRole('radiogroup')).getAllByRole('radio', { checked: false })).toHaveLength(5);
    for (let index = 0; index < 8; index += 1) await answerByKey(user, String(index % 5 + 1));
    await screen.findByRole('region', { name: '体质测评结果' });
    await user.click(screen.getByRole('button', { name: '核对作答' }));
    await user.click(within(screen.getByRole('list', { name: '已作答题目' })).getByRole('button', { name: /^第 8 题/ }));
    expect(screen.getByRole('heading', { name: '女性适用测试问题？' })).toBeVisible();
    expect(screen.queryByText('男性适用测试问题？')).not.toBeInTheDocument();
    await user.keyboard('5');
    await user.click(screen.getByRole('button', { name: '保存并重新计分' }));
    await screen.findByRole('region', { name: '体质测评结果' });
    expect(client.assessConstitution).toHaveBeenLastCalledWith({ questionnaireId: 'GBT46939-2025', sex: 'female', answers: { q1: 1, q2: 2, q3: 3, q4: 4, q5: 5, q6: 1, q7: 2, q8f: 5 } });
  });

  it('blocks duplicate scoring, disables edits while pending and recovers from a sanitized error', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    let reject!: (reason: unknown) => void;
    const client = createClientStub({ assessConstitution: vi.fn().mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; })).mockResolvedValueOnce(createAssessmentDto()) });
    renderForm(client);
    await complete(user);
    fireEvent.submit(screen.getByRole('form'));
    fireEvent.submit(screen.getByRole('form'));
    await waitFor(() => expect(client.assessConstitution).toHaveBeenCalledOnce());
    expect(screen.getByRole('status')).toHaveTextContent('正在按量表规则计分');
    expect(screen.getByRole('button', { name: '更换' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '返回修改' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '结束并销毁' })).toBeEnabled();
    await act(async () => { reject(new Error('raw server failure')); });
    expect(await screen.findByRole('alert')).toHaveTextContent('测评暂未完成');
    expect(screen.queryByText(/raw server/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '重新计分' }));
    expect(await screen.findByRole('region', { name: '体质测评结果' })).toBeVisible();
    expect(client.assessConstitution).toHaveBeenCalledTimes(2);
  });

  it('discards a late score when ending the standalone session', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    let resolve!: (value: ReturnType<typeof createAssessmentDto>) => void;
    const client = createClientStub({ assessConstitution: vi.fn(() => new Promise<ReturnType<typeof createAssessmentDto>>((done) => { resolve = done; })) });
    renderForm(client);
    await complete(user);
    await user.click(screen.getByRole('button', { name: '结束并销毁' }));
    await user.click(screen.getByRole('button', { name: '确认销毁' }));
    await user.click(screen.getByRole('radio', { name: '女性量表' }));
    await act(async () => { resolve(createAssessmentDto()); });
    expect(screen.queryByRole('region', { name: '体质测评结果' })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: /已答 0/ })).toBeVisible();
    expect(screen.getByRole('img', { name: /当前第 1 题/ })).toBeVisible();
  });

  it('retains confirmation, Escape and focus in clients without native anchored popovers', async () => {
    vi.stubGlobal('CSS', { supports: () => false });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { client } = renderForm();
    await user.click(screen.getByRole('radio', { name: '男性量表' }));
    await answerByKey(user, '3');
    const change = screen.getByRole('button', { name: '更换' });
    for (const cancel of ['button', 'Escape']) {
      await user.click(change);
      const confirmation = screen.getByRole('alertdialog', { name: '更换将清空已作答的 1 题' });
      expect(confirmation).toBeVisible();
      expect(confirmation).not.toHaveAttribute('popover');
      expect(screen.getByRole('button', { name: '取消' })).toHaveFocus();
      fireEvent.submit(screen.getByRole('form'));
      expect(client.assessConstitution).not.toHaveBeenCalled();
      if (cancel === 'button') await user.click(screen.getByRole('button', { name: '取消' }));
      else await user.keyboard('{Escape}');
      expect(change).toHaveFocus();
      expect(screen.queryByRole('button', { name: '确认' })).not.toBeInTheDocument();
      expect(screen.getByRole('img', { name: /当前第 2 题/ })).toBeVisible();
      expect(screen.getByRole('img', { name: /已答 1/ })).toBeVisible();
    }
    await user.click(screen.getByRole('button', { name: '上一题' }));
    expect(screen.getByRole('radio', { name: '3 有时（有些）' })).toBeChecked();
    await user.click(change);
    await user.click(screen.getByRole('button', { name: '确认' }));
    expect(screen.getByRole('radio', { name: '男性量表' })).toHaveFocus();
    expect(screen.queryByRole('img', { name: /已答/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '女性量表' }));
    expect(screen.getByRole('img', { name: /已答 0/ })).toBeVisible();
    expect(screen.getByText('女性版', { exact: true })).toBeVisible();
    expect(document.querySelector('input[type="radio"]')).toBeNull();
  });

  it('keeps the selected edition and clears expanded state when the native popup closes', async () => {
    vi.stubGlobal('CSS', { supports: (condition: string) => condition === 'top: anchor(bottom)' });
    const prototype = HTMLElement.prototype;
    const original = Object.getOwnPropertyDescriptors(prototype);
    // JSDOM does not paint popovers, so reflect the browser's visibility change.
    const showPopover = vi.fn(function (this: HTMLElement) { this.style.display = 'flex'; });
    const hidePopover = vi.fn(function (this: HTMLElement) { this.style.display = 'none'; });
    Object.defineProperties(prototype, {
      showPopover: { configurable: true, value: showPopover },
      hidePopover: { configurable: true, value: hidePopover },
    });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await user.click(screen.getByRole('radio', { name: '男性量表' }));
      await answerByKey(user, '3');
      const change = screen.getByRole('button', { name: '更换' });
      await user.click(change);
      const confirmation = screen.getByRole('alertdialog', { name: '更换将清空已作答的 1 题' });
      expect(confirmation).toHaveAttribute('popover', 'auto');
      expect(change).toHaveAttribute('popovertarget', confirmation.id);
      expect(showPopover).toHaveBeenCalledOnce();
      expect(within(confirmation).getByRole('button', { name: '取消' })).toHaveFocus();

      hidePopover.mockClear();
      fireEvent(confirmation, Object.assign(new Event('beforetoggle'), { newState: 'closed' }));
      expect(hidePopover).toHaveBeenCalledOnce();
      expect(change).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByRole('img', { name: /已答 1/ })).toBeVisible();
    } finally {
      for (const method of ['showPopover', 'hidePopover']) {
        const descriptor = original[method];
        if (descriptor) Object.defineProperty(prototype, method, descriptor);
        else Reflect.deleteProperty(prototype, method);
      }
    }
  });

  it('returns directly to gender selection with no confirmation before any answer exists', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await user.click(screen.getByRole('radio', { name: '女性量表' }));
    await user.click(screen.getByRole('button', { name: '更换' }));
    expect(screen.queryByRole('button', { name: '确认' })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '男性量表' })).toHaveFocus();
    expect(screen.getAllByRole('radio', { checked: false })).toHaveLength(2);
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('heading', { name: '测试问题 1？' })).toHaveFocus();
    expect(screen.getByRole('img', { name: /已答 0/ })).toBeVisible();
  });
});
