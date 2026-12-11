import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionVisibility } from '../../../components/layout/SessionVisibility';
import { createAssessmentDto } from '../../../test/learning-fixtures';
import { mapAssessment } from '../presentation/map-constitution';
import { ConstitutionDimension } from './ConstitutionDimension';
import { ConstitutionResults } from './ConstitutionResults';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('constitution motion lifecycle', () => {
  it('cancels cosmetic timers on hiding and does not restart them when the retained session returns', () => {
    const assessment = mapAssessment(createAssessmentDto());
    const dimension = { id: 'balanced', shortName: '平和', answered: true, current: false, count: '1/2', label: '平和质：1/2', fillWidth: '50%' };
    function Content({ visible, complete }: { visible: boolean; complete: boolean }) {
      return <SessionVisibility.Provider value={visible}>
        <div role="list" aria-label="维度作答进度"><ConstitutionDimension dimension={complete ? { ...dimension, count: '✓' } : dimension} /></div>
        <ConstitutionResults assessment={assessment} reveal />
      </SessionVisibility.Provider>;
    }
    const view = render(<Content visible complete={false} />);
    view.rerender(<Content visible complete />);
    // Flush jsdom's zero-delay native selectionchange from heading focus.
    act(() => { vi.advanceTimersByTime(0); });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    view.rerender(<Content visible={false} complete />);
    expect(vi.getTimerCount()).toBe(0);
    expect(within(screen.getByRole('list', { name: '维度作答进度' })).getByRole('listitem')).toHaveTextContent('✓');
    expect(screen.getByRole('region', { name: '体质测评结果' })).toHaveAttribute('data-reveal', 'false');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    view.rerender(<Content visible complete />);
    expect(vi.getTimerCount()).toBe(0);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('consumes a submitted reveal after 400ms and never reveals or takes focus for hidden or directly mounted results', () => {
    const assessment = mapAssessment(createAssessmentDto());
    const view = render(<ConstitutionResults assessment={assessment} reveal />);
    expect(screen.getByRole('region', { name: '体质测评结果' })).toHaveAttribute('data-reveal', 'true');
    expect(screen.getByRole('heading', { name: '平和质' })).toHaveFocus();
    act(() => { vi.advanceTimersByTime(400); });
    expect(screen.getByRole('region', { name: '体质测评结果' })).toHaveAttribute('data-reveal', 'false');
    view.unmount();
    const hidden = render(<SessionVisibility.Provider value={false}><ConstitutionResults assessment={assessment} reveal /></SessionVisibility.Provider>);
    expect(screen.getByRole('region', { name: '体质测评结果' })).toHaveAttribute('data-reveal', 'false');
    expect(screen.getByRole('heading', { name: '平和质' })).not.toHaveFocus();
    hidden.unmount();
    render(<ConstitutionResults assessment={assessment} />);
    expect(screen.getByRole('region', { name: '体质测评结果' })).toHaveAttribute('data-reveal', 'false');
  });
});
