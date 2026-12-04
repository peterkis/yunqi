import { Profiler } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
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

describe('golden fusion and the service hour', () => {
  it('shows one decorated wheel with the annual card first across a service-clock update', () => {
    const dto = createLearningDto();
    const learning = mapLearning(dto);
    const { container, rerender } = render(<View learning={learning} />);
    const page = container.querySelector('.current-overview')!;
    expect(page).toHaveAttribute('data-current-fusion');
    expect(screen.queryByRole('combobox', { name: '观感方案' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: '动效幅度' })).toBeNull();
    expect(screen.queryByRole('group', { name: '时辰天光预览' })).toBeNull();
    expect(container.querySelector('.fusion-breath-field, .fusion-breath')).toBeNull();
    expect(container.querySelectorAll('.fusion-solar-tick')).toHaveLength(24);
    expect(container.querySelectorAll('.fusion-particle')).toHaveLength(0);
    expect(page.firstElementChild?.nextElementSibling).toHaveClass('current-overview__annual');
    expect(container.querySelector('.fusion-care')).toBeNull();
    const next = mapLearning({ ...dto, facts: { ...dto.facts,
      input: { ...dto.facts.input, localTime: '2026-06-19T09:31:00+08:00' } } });
    rerender(<View learning={next} />);
    expect(container.querySelector('.fusion-care')).toBeNull();
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', learning.annualWheel.label);
  });

  it('supports keyboard inspection, roving selection and Escape without committing a stage', async () => {
    const user = userEvent.setup();
    const learning = mapLearning(createLearningDto());
    const { container } = render(<View learning={learning} />);
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.fusion-ring-hit')];
    expect(buttons.filter(button => button.tabIndex === 0)).toHaveLength(1);
    act(() => buttons[0].focus());
    expect(container.querySelector('.fusion-dial-tooltip')).toHaveTextContent(learning.facts.timeline[0].hostQi);
    await user.keyboard('{ArrowRight}');
    expect(buttons[1]).toHaveFocus();
    expect(container.querySelector('.fusion-dial-tooltip__phase')).toHaveTextContent(learning.facts.timeline[1].name);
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
    expect(container.querySelector('.fusion-dial-tooltip')).toBeNull();
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', learning.annualWheel.label);
  });

  it('highlights true repeated entities and preserves focused ownership after pointer exit', () => {
    const learning = mapLearning(createLearningDto());
    const { container, rerender } = render(<View learning={learning} />);
    const annualMovement = container.querySelector<HTMLElement>('.fusion-annual-value[data-atmosphere-binding$="annual:movement"]')!;
    const relation = container.querySelector('.fusion-annual-relation')!;
    act(() => annualMovement.focus());
    expect(relation).toHaveAttribute('data-resonance', 'quiet');
    expect(container.querySelectorAll('[data-ring="movement"] > g[data-emphasis="related"]')).toHaveLength(learning.movements.length);
    const qi = screen.getByRole('region', { name: '当步气' });
    fireEvent.pointerOver(qi, { pointerType: 'mouse' });
    fireEvent.pointerMove(qi, { pointerType: 'mouse' });
    expect(qi).toHaveAttribute('data-resonance', 'related');
    fireEvent.pointerOver(annualMovement, { pointerType: 'mouse', relatedTarget: qi });
    expect(relation).toHaveAttribute('data-resonance', 'quiet');
    rerender(<View learning={{ ...learning }} />);
    expect(relation).toHaveAttribute('data-resonance', 'quiet');
    act(() => window.dispatchEvent(new Event('blur')));
    expect(relation).not.toHaveAttribute('data-resonance');
    rerender(<View learning={learning} visible={false} />);
    expect(container.querySelector('.current-overview')).toHaveAttribute('data-fusion-running', 'false');
  });

  it('keeps exact endpoint ratios as separate unrotated marker facts', () => {
    const dto = createLearningDto();
    const learning = mapLearning({ ...dto,
      facts: { ...dto.facts, currentStepProgress: { ...dto.facts.currentStepProgress, elapsedRatio: 0 } },
      currentMovementProgress: { ...dto.currentMovementProgress, elapsedRatio: 1 },
    });
    const { container } = render(<View learning={learning} />);
    expect(container.querySelector('.fusion-progress-dot[data-kind="qi"]')).toHaveAttribute('data-progress', '0');
    expect(container.querySelector('.fusion-progress-dot[data-kind="movement"]')).toHaveAttribute('data-progress', '1');
    for (const marker of container.querySelectorAll('.fusion-progress-dot')) expect(marker.closest('.fusion-orbit')).toBeNull();
    expect(container.querySelector('g[data-kind="qi"] .fusion-progress-arc')).toBeNull();
    expect(container.querySelector('g[data-kind="movement"] .fusion-progress-arc')).not.toBeNull();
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
    expect(container.querySelector('.fusion-dial-tooltip__phase')).toHaveTextContent(learning.facts.timeline[0].name);
    await user.keyboard('{ArrowRight}');
    expect(container.querySelector('.fusion-dial-tooltip__phase')).toHaveTextContent(learning.facts.timeline[1].name);
    fireEvent.pointerMove(annual, { pointerType: 'mouse', clientX: 10, clientY: 10 });
    expect(container.querySelector('.fusion-dial-tooltip')).toBeNull();
    const before = commits.mock.calls.length;
    for (let index = 0; index < 10; index += 1) {
      fireEvent.pointerMove(annual, { pointerType: 'mouse', clientX: 10 + index, clientY: 10 });
    }
    expect(commits).toHaveBeenCalledTimes(before);
    await user.keyboard('{Home}');
    expect(container.querySelector('.fusion-dial-tooltip__phase')).toHaveTextContent(learning.facts.timeline[0].name);
    await user.keyboard('{Escape}');
    expect(container.querySelector('.fusion-astrolabe')).toHaveFocus();
    expect(container.querySelector('.fusion-dial-tooltip')).toBeNull();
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
    expect(container.querySelector('.fusion-inspection-caption')).toHaveTextContent(nextStep.name);
    const movement = screen.getByRole('region', { name: '当步运' });
    if (input === 'focus') act(() => movement.focus());
    else fireEvent.pointerOver(movement, { pointerType: 'mouse' });
    const nextMovement = { ...dto.currentMovement, index: 3, name: '三之运' };
    rerender(<View learning={mapLearning({ ...nextDto, currentMovement: nextMovement, movements: [dto.currentMovement, nextMovement] })} />);
    expect(screen.getByRole('region', { name: '当步运' })).toBe(movement);
    expect(container.querySelector('.fusion-inspection-caption')).toHaveTextContent('三之运');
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
    expect(view.container.querySelector('.fusion-inspection-caption')).toHaveTextContent(learning.facts.currentStep.name);
    const afterFirstMove = commits.mock.calls.length;
    for (let index = 0; index < 10; index += 1) {
      fireEvent.pointerMove(qi, { pointerType: 'mouse', clientX: 12 + index, clientY: 10 });
    }
    expect(commits).toHaveBeenCalledTimes(afterFirstMove);
  });

});
