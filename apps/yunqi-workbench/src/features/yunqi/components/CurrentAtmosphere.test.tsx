import { Profiler } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { MotionProvider } from '../../../providers/MotionProvider';
import { SessionVisibility } from '../../../components/layout/SessionVisibility';
import { createLearningDto } from '../../../test/learning-fixtures';
import { mapLearning } from '../presentation/map-learning';
import { CurrentYunQiPage } from './CurrentYunQiPage';

beforeEach(() => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
});
afterEach(() => vi.restoreAllMocks());

function View({ visible = true, learning = mapLearning(createLearningDto()) }) {
  return <MemoryRouter><MotionProvider><SessionVisibility.Provider value={visible}>
    <CurrentYunQiPage viewModel={learning.facts} learning={learning} />
  </SessionVisibility.Provider></MotionProvider></MemoryRouter>;
}

describe('current atmosphere controls and reading', () => {
  it('defaults to golden fusion and switches all seven modes without changing supplied facts', async () => {
    const user = userEvent.setup();
    const learning = mapLearning(createLearningDto());
    const { container } = render(<View learning={learning} />);
    const page = container.querySelector('.current-overview')!;
    expect(page).toHaveAttribute('data-fusion-mode', '6');
    expect(screen.getByRole('combobox', { name: '观感方案' })).toHaveValue('6');
    const name = screen.getByRole('img').getAttribute('aria-label');
    const combinations = [
      ['0', 0, 0, 0, 0], ['1', 2, 0, 0, 0], ['2', 0, 24, 0, 0],
      ['3', 0, 0, 1, 0], ['4', 0, 0, 0, 20], ['5', 0, 0, 0, 0], ['6', 2, 24, 1, 0],
    ] as const;
    for (const [mode, breaths, ticks, care, particles] of combinations) {
      await user.selectOptions(screen.getByRole('combobox', { name: '观感方案' }), mode);
      expect(page).toHaveAttribute('data-fusion-mode', mode);
      expect(container.querySelectorAll('.fusion-breath')).toHaveLength(breaths);
      expect(container.querySelectorAll('.fusion-solar-tick')).toHaveLength(ticks);
      expect(container.querySelectorAll('.fusion-care')).toHaveLength(care);
      expect(container.querySelectorAll('.fusion-particle')).toHaveLength(particles);
      expect(screen.getByRole('img')).toHaveAttribute('aria-label', name);
    }
  });

  it('changes amplitude locally and keeps four previews independent from the API snapshot', async () => {
    const user = userEvent.setup();
    const learning = mapLearning(createLearningDto());
    const { container, rerender } = render(<View learning={learning} />);
    const page = container.querySelector('.current-overview')!;
    await user.click(screen.getByRole('radio', { name: '轻柔' }));
    expect(page).toHaveAttribute('data-fusion-amplitude', 'gentle');
    await user.keyboard('{End}');
    expect(page).toHaveAttribute('data-fusion-amplitude', 'vivid');
    expect(screen.getByRole('radio', { name: '鲜明' })).toHaveFocus();
    const wheelLabel = screen.getByRole('img').getAttribute('aria-label');
    for (const branch of ['巳', '午', '申', '亥']) {
      await user.click(screen.getByRole('button', { name: '预览' + branch + '时' }));
      expect(container.querySelector('.fusion-care')).toHaveTextContent('预览 · ' + branch + '时');
      expect(screen.getByRole('img')).toHaveAttribute('aria-label', wheelLabel);
    }
    const dto = createLearningDto();
    const next = mapLearning({ ...dto, facts: { ...dto.facts, input: { ...dto.facts.input, localTime: '2026-06-19T09:31:00+08:00' } } });
    rerender(<View learning={next} />);
    expect(container.querySelector('.fusion-care')).toHaveTextContent('预览 · 亥时');
    await user.click(screen.getByRole('button', { name: '实时' }));
    expect(container.querySelector('.fusion-care')).toHaveTextContent('实时 · 巳时');
    expect(container.querySelector('.fusion-care')).toHaveAttribute('data-preview', 'false');
  });

  it('supports keyboard inspection, roving selection and Escape without committing a stage', async () => {
    const user = userEvent.setup();
    const learning = mapLearning(createLearningDto());
    const { container } = render(<View learning={learning} />);
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.fusion-ring-hit')];
    expect(buttons.filter(button => button.tabIndex === 0)).toHaveLength(1);
    act(() => buttons[0].focus());
    expect(container.querySelector('.fusion-readout')).toHaveTextContent(learning.facts.timeline[0].hostQi);
    await user.keyboard('{ArrowRight}');
    expect(buttons[1]).toHaveFocus();
    expect(container.querySelector('.fusion-readout h3')).toHaveTextContent(learning.facts.timeline[1].name);
    await user.keyboard('{End}');
    expect(buttons.at(-1)).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(buttons[0]).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(buttons.at(-1)).toHaveFocus();
    await user.keyboard('{Home}');
    expect(buttons[0]).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(container.querySelector('.fusion-astrolabe')).toHaveFocus();
    expect(container.querySelector('.fusion-readout')).toBeNull();
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', learning.annualWheel.label);
  });

  it('highlights true repeated entities and preserves focused ownership after pointer exit', () => {
    const learning = mapLearning(createLearningDto());
    const { container, rerender } = render(<View learning={learning} />);
    const annualMovement = container.querySelector<HTMLElement>('.fusion-annual-value[data-atmosphere-binding$="annual:movement"]')!;
    const relation = container.querySelector('.fusion-annual-relation')!;
    const wheel = container.querySelector('.fusion-wheel-surface')!;
    act(() => annualMovement.focus());
    expect(relation).toHaveAttribute('data-resonance', 'related');
    expect(wheel).toHaveAttribute('data-resonance', 'related');
    const qi = screen.getByRole('region', { name: '当步气' });
    fireEvent.pointerOver(qi, { pointerType: 'mouse' });
    fireEvent.pointerMove(qi, { pointerType: 'mouse' });
    expect(qi).toHaveAttribute('data-resonance', 'related');
    fireEvent.pointerOut(qi, { relatedTarget: annualMovement });
    expect(relation).toHaveAttribute('data-resonance', 'related');
    rerender(<View learning={{ ...learning }} />);
    expect(relation).toHaveAttribute('data-resonance', 'related');
    act(() => window.dispatchEvent(new Event('blur')));
    expect(relation).not.toHaveAttribute('data-resonance');
    rerender(<View learning={learning} visible={false} />);
    expect(container.querySelector('.current-overview')).toHaveAttribute('data-fusion-running', 'false');
  });

  it('keeps exact endpoint ratios as separate unrotated marker facts and removes them in static mode', async () => {
    const user = userEvent.setup();
    const dto = createLearningDto();
    const learning = mapLearning({ ...dto,
      facts: { ...dto.facts, currentStepProgress: { ...dto.facts.currentStepProgress, elapsedRatio: 0 } },
      currentMovementProgress: { ...dto.currentMovementProgress, elapsedRatio: 1 },
    });
    const { container } = render(<View learning={learning} />);
    expect(container.querySelector('.fusion-progress-dot[data-kind="qi"]')).toHaveAttribute('data-progress', '0');
    expect(container.querySelector('.fusion-progress-dot[data-kind="movement"]')).toHaveAttribute('data-progress', '1');
    for (const marker of container.querySelectorAll('.fusion-progress-dot')) expect(marker.closest('.fusion-orbit')).toBeNull();
    await user.selectOptions(screen.getByRole('combobox', { name: '观感方案' }), '0');
    expect(container.querySelectorAll('.fusion-loop, .fusion-ring-hit')).toHaveLength(0);
    expect(within(screen.getByRole('radiogroup', { name: '动效幅度' })).getAllByRole('radio').every(button => button.hasAttribute('disabled'))).toBe(true);
    expect(screen.getByRole('region', { name: '当步运' }).querySelector('.current-period-cell')).toHaveStyle({ gridColumn: '3' });
  });

  it('hands ring reading to the keyboard while the pointer stays on another card', async () => {
    const user = userEvent.setup();
    const commits = vi.fn();
    const learning = mapLearning(createLearningDto());
    const { container } = render(<Profiler id="ownership" onRender={commits}><View learning={learning} /></Profiler>);
    const annual = container.querySelector<HTMLElement>('.fusion-annual-value')!;
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.fusion-ring-hit')];
    fireEvent.pointerOver(annual, { pointerType: 'mouse' });
    act(() => buttons[0].focus());
    expect(container.querySelector('.fusion-readout h3')).toHaveTextContent(learning.facts.timeline[0].name);
    await user.keyboard('{ArrowRight}');
    expect(container.querySelector('.fusion-readout h3')).toHaveTextContent(learning.facts.timeline[1].name);
    fireEvent.pointerMove(annual, { pointerType: 'mouse', clientX: 10, clientY: 10 });
    expect(container.querySelector('.fusion-readout')).toBeNull();
    const before = commits.mock.calls.length;
    for (let index = 0; index < 10; index += 1) {
      fireEvent.pointerMove(annual, { pointerType: 'mouse', clientX: 10 + index, clientY: 10 });
    }
    expect(commits).toHaveBeenCalledTimes(before);
    await user.keyboard('{Home}');
    expect(container.querySelector('.fusion-readout h3')).toHaveTextContent(learning.facts.timeline[0].name);
    await user.keyboard('{Escape}');
    expect(container.querySelector('.fusion-astrolabe')).toHaveFocus();
    expect(container.querySelector('.fusion-readout')).toBeNull();
  });

  it.each(['focus', 'pointer'] as const)('refreshes the live card binding after a phase change while %s stays in place', (input) => {
    const dto = createLearningDto();
    const learning = mapLearning(dto);
    const { container, rerender } = render(<View learning={learning} />);
    const qi = screen.getByRole('region', { name: '当步气' });
    if (input === 'focus') act(() => qi.focus());
    else fireEvent.pointerOver(qi, { pointerType: 'mouse' });
    // Synthetic mapper fixtures test ownership, not a calendar boundary oracle.
    const nextStep = dto.facts.sixQi.steps.find(step => step.index !== dto.facts.currentStep.index)!;
    const nextDto = { ...dto, facts: { ...dto.facts, currentStep: nextStep } };
    rerender(<View learning={mapLearning(nextDto)} />);
    expect(screen.getByRole('region', { name: '当步气' })).toBe(qi);
    expect(container.querySelector('.fusion-readout h3')).toHaveTextContent(nextStep.name);
    const movement = screen.getByRole('region', { name: '当步运' });
    if (input === 'focus') act(() => movement.focus());
    else fireEvent.pointerOver(movement, { pointerType: 'mouse' });
    const nextMovement = { ...dto.currentMovement, index: 3, name: '三之运' };
    rerender(<View learning={mapLearning({ ...nextDto, currentMovement: nextMovement, movements: [dto.currentMovement, nextMovement] })} />);
    expect(screen.getByRole('region', { name: '当步运' })).toBe(movement);
    expect(container.querySelector('.fusion-readout h3')).toHaveTextContent('三之运');
    if (input === 'focus') expect(movement).toHaveFocus();
  });


  it.each(['blur', 'hidden'] as const)('resumes pointer reading on the first move after %s without another boundary event', (reason) => {
    const commits = vi.fn();
    const learning = mapLearning(createLearningDto());
    const content = (visible = true) => <Profiler id="wake" onRender={commits}><View visible={visible} learning={learning} /></Profiler>;
    const view = render(content());
    const qi = screen.getByRole('region', { name: '当步气' });
    fireEvent.pointerOver(qi, { pointerType: 'mouse' });
    expect(qi).toHaveAttribute('data-resonance', 'related');
    if (reason === 'blur') act(() => window.dispatchEvent(new Event('blur')));
    else view.rerender(content(false));
    expect(qi).not.toHaveAttribute('data-resonance');
    if (reason === 'blur') act(() => window.dispatchEvent(new Event('focus')));
    else view.rerender(content());
    expect(view.container.querySelector('.current-overview')).toHaveAttribute('data-fusion-awake', 'true');
    expect(qi).not.toHaveAttribute('data-resonance');

    fireEvent.pointerMove(qi, { pointerType: 'mouse', clientX: 11, clientY: 10 });
    expect(qi).toHaveAttribute('data-resonance', 'related');
    expect(view.container.querySelector('.fusion-readout h3')).toHaveTextContent(learning.facts.currentStep.name);
    const afterFirstMove = commits.mock.calls.length;
    for (let index = 0; index < 10; index += 1) {
      fireEvent.pointerMove(qi, { pointerType: 'mouse', clientX: 12 + index, clientY: 10 });
    }
    expect(commits).toHaveBeenCalledTimes(afterFirstMove);
  });

});
