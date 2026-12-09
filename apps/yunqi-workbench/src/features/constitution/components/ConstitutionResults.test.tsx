import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createAssessmentDto, createBirthComparisonDto } from '../../../test/learning-fixtures';
import { mapBirthComparison } from '../../yunqi/presentation/map-learning';
import { mapAssessment, mapConstitutionContext } from '../presentation/map-constitution';
import { ConstitutionContext, ConstitutionContextDetails } from './ConstitutionContext';
import { ConstitutionResults } from './ConstitutionResults';

describe('constitution result and snapshot', () => {
  it('copies the current full assessment record without submitting its enclosing form', async () => {
    const user = userEvent.setup();
    const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
    const dto = createAssessmentDto();
    const mixed = mapAssessment({ ...dto, matchedTypes: ['qi_deficiency', 'yang_deficiency'], tendencyTypes: ['phlegm_dampness'],
      results: dto.results.map((result, index) => ({ ...result,
        status: index === 1 || index === 2 ? 'yes' : index === 4 ? 'tendency' : 'no' })) });
    const { rerender } = render(<form onSubmit={submit}><ConstitutionResults assessment={mixed} /></form>);
    await user.click(screen.getByRole('button', { name: '复制体质测评结果' }));
    expect(await navigator.clipboard.readText()).toBe('中医体质测评（GB/T 46939-2025）提示：气虚质、阳虚质（兼夹）；有痰湿质倾向。');
    expect(submit).not.toHaveBeenCalled();

    rerender(<form onSubmit={submit}><ConstitutionResults assessment={mapAssessment(dto)} /></form>);
    await user.click(screen.getByRole('button', { name: '复制体质测评结果' }));
    expect(await navigator.clipboard.readText()).toBe('中医体质测评（GB/T 46939-2025）提示：平和质。');
    expect(submit).not.toHaveBeenCalled();
  });

  it('retains coexisting types and candidates, with grouped matches, tendencies and original API explanations', async () => {
    const user = userEvent.setup();
    const birth = mapBirthComparison(createBirthComparisonDto());
    const comparison = { ...birth, ambiguous: true, candidates: [...birth.candidates, { ...birth.candidates[0], label: '候选二' }] };
    const context = mapConstitutionContext(comparison.current, comparison);
    const dto = createAssessmentDto();
    const assessment = mapAssessment({ ...dto, matchedTypes: ['qi_deficiency', 'yang_deficiency'], tendencyTypes: ['yin_deficiency', 'phlegm_dampness'],
      results: dto.results.map((result, index) => ({ ...result, status: index === 1 || index === 2 ? 'yes' : index === 3 || index === 4 ? 'tendency' : 'no' })) });
    render(<><ConstitutionContext context={context} /><ConstitutionContextDetails context={context} /><ConstitutionResults assessment={assessment} context={context} /></>);
    const result = screen.getByRole('region', { name: '体质测评结果' });
    expect(within(result).getByRole('heading', { name: '偏颇质兼夹' })).toHaveFocus();
    expect(within(result).getByRole('group', { name: '符合判定的体质' })).not.toHaveTextContent('兼夹');
    expect([...result.querySelectorAll('.constitution-matched-types .constitution-match-chip')].map((chip) => chip.textContent)).toEqual(['气虚质 0', '阳虚质 0']);
    expect([...result.querySelectorAll('.constitution-tendency-types .ds-relation__chip')].map((chip) => chip.textContent)).toEqual(['阴虚 倾向', '痰湿 倾向']);
    expect(result.querySelectorAll('[data-leading="true"] .constitution-match-chip')).toHaveLength(2);
    expect(result.querySelectorAll('.constitution-tendency-types .ds-relation__chip--favorable')).toHaveLength(2);
    expect(within(result).getByRole('group', { name: '倾向体质' })).not.toHaveTextContent(/\d/);
    const standards = within(result).getByRole('button', { name: '判定标准' });
    const formula = within(result).getByText('100 × (原始分 − 条目数)');
    expect(formula).not.toBeVisible();
    await user.click(standards);
    expect(standards).toHaveAttribute('aria-expanded', 'true');
    expect(formula).toBeVisible();
    expect(formula.parentElement).toHaveTextContent('100 × (原始分 − 条目数) ÷ (4 × 条目数)');
    expect(within(result).getByRole('heading', { name: '偏颇质判定阈值' })).toBeVisible();
    expect(within(result).getByText('≥30 且 <40')).toBeVisible();
    expect(within(result).getByText('本类 ≥60 时，其余八项均 <30 为“是”，均 <40 且未达前项为“基本是”。')).toBeVisible();
    await user.click(standards);
    expect(formula).not.toBeVisible();
    expect(result.querySelector('.constitution-result-navigation')).toBeNull();
    expect(within(result).queryByRole('button', { name: '返回修改' })).not.toBeInTheDocument();
    expect([...result.querySelectorAll('.constitution-bar-label')].map((node) => node.textContent)).toEqual(['气虚', '阳虚', '阴虚', '痰湿', '湿热', '血瘀', '气郁', '特禀', '平和']);
    for (const item of assessment.results) {
      const chart = within(result).getByRole('img', { name: item.chartLabel });
      expect(chart).toBeVisible();
      expect(within(chart.closest('li')!).getByText(item.displayScore)).toHaveClass('num');
      expect(chart.closest('li')?.children).toHaveLength(3);
    }
    expect(result.querySelectorAll('.constitution-chart-guide')).toHaveLength(2);
    const balanced = within(result).getByRole('list', { name: '平和质转化分' });
    expect(balanced.closest('.constitution-chart-plot')).toBeNull();
    expect(within(balanced).getByRole('img')).toHaveAccessibleName(/参考刻度60，还需结合其余八项/);
    expect(result.querySelector('.constitution-chart-plot')).not.toContainElement(balanced);
    expect(result.querySelectorAll('[data-tone="primary"]')).toHaveLength(2);
    expect(result.querySelectorAll('[data-tone="secondary"]')).toHaveLength(2);
    expect(result.querySelectorAll('[data-tone="neutral"]')).toHaveLength(5);
    const parallel = within(result).getByRole('region', { name: '与运气互参' });
    expect([...parallel.querySelectorAll('dt')].map((node) => node.textContent)).toEqual(['体质', '先天', '当下']);
    expect(parallel.querySelector('dd')?.textContent?.replaceAll('\u202f', ' ')).toBe('偏颇质兼夹 · 2 项（主：气虚、阳虚）\n倾向 · 阴虚、痰湿');
    expect(parallel.querySelector('dd')).toHaveAttribute('aria-label', '是：气虚质、阳虚质；倾向：阴虚质、痰湿质');
    expect(parallel).toHaveTextContent('候选二');
    expect(parallel.lastElementChild).toHaveClass('constitution-meta');
    expect(parallel.lastElementChild?.textContent).toBe('体质、先天、当下三者并列供医师综合判断，系统不自动辨证、不给方药。');
    expect(result).not.toHaveTextContent(/风险|易患|预测|高危/);
    await user.click(screen.getByText('本次对照快照与候选区间'));
    expect(within(screen.getByRole('region', { name: '候选二' })).getByText('可能区间', { exact: true })).toBeVisible();
    expect(screen.getByRole('region', { name: '候选二' }).querySelectorAll('time')).toHaveLength(2);
    expect(within(result).queryByText('判定说明与边界')).not.toBeInTheDocument();
    expect(within(result).queryByText(dto.summary)).not.toBeInTheDocument();
  });

  it.each([1, 2, 7])('renders the summary heading for %i matches, listing chips only for mixed types', (count) => {
    const dto = createAssessmentDto();
    const matches = dto.results.slice(1, count + 1);
    render(<ConstitutionResults assessment={mapAssessment({ ...dto, matchedTypes: matches.map((result) => result.id),
      results: dto.results.map((result) => ({ ...result, status: matches.some((match) => match.id === result.id) ? 'yes' : 'no' })) })} />);
    const decision = screen.getByRole('region', { name: '量表判定' });
    expect(within(decision).getByRole('heading')).toHaveTextContent(count === 1 ? '气虚质' : '偏颇质兼夹');
    expect([...decision.querySelectorAll('.constitution-matched-types .constitution-match-chip')].map((chip) => chip.textContent)).toEqual(count >= 2 ? matches.map((result) => result.name + ' ' + result.score) : []);
    if (count === 1) expect(decision.querySelector('.constitution-matched-types')).toBeNull();
    expect(within(decision).queryByText(dto.summary)).not.toBeInTheDocument();
    const summary = document.querySelector('.constitution-reference-summary');
    expect(summary).toHaveTextContent(count >= 2 ? `偏颇质兼夹 · ${count} 项` : matches.map((type) => type.name.replace(/质$/, '')).join('、'));
    expect(summary).toHaveAttribute('aria-label', `是：${matches.map((type) => type.name).join('、')}`);
  });

  it('keeps a single balanced heading and tendencies without a duplicate matched row or version disclosure', () => {
    const dto = createAssessmentDto();
    const { rerender } = render(<ConstitutionResults assessment={mapAssessment(dto)} />);
    expect(screen.getByRole('heading', { name: '平和质' })).toBeVisible();
    expect(document.querySelector('.constitution-matched-types')).toBeNull();
    expect(document.querySelector('.constitution-tendency-types')).toBeNull();
    const tendency = dto.results[1];
    const assessment = mapAssessment({ ...dto, sex: 'female', matchedTypes: [], tendencyTypes: [tendency.id],
      results: dto.results.map((result, index) => ({ ...result, status: index === 0 ? 'basically' : index === 1 ? 'tendency' : 'no' })) });
    rerender(<ConstitutionResults assessment={assessment} />);
    expect(screen.getByRole('heading', { name: '基本是平和质' })).toBeVisible();
    expect(document.querySelector('.constitution-matched-types')).toBeNull();
    expect(document.querySelector('.constitution-tendency-types .ds-relation__chip')).toHaveTextContent('气虚 倾向');
    expect(document.querySelector('.constitution-bar[data-balanced][data-tone="neutral"] .constitution-bar-label')).toHaveTextContent('平和');
    expect(screen.queryByText('本次量表版本')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '更换' })).not.toBeInTheDocument();
  });

  it('shows tendencies beside the no-match title without inventing a matched type or showing chip scores', () => {
    const dto = createAssessmentDto();
    render(<ConstitutionResults assessment={mapAssessment({ ...dto, matchedTypes: [], tendencyTypes: ['yang_deficiency', 'yin_deficiency'],
      results: dto.results.map((result, index) => ({ ...result, score: index === 2 ? 37.5 : 0, status: index === 2 || index === 3 ? 'tendency' : 'no' })) })} />);
    const decision = screen.getByRole('region', { name: '量表判定' });
    expect(within(decision).getByRole('heading', { name: '未达明确类型' })).toHaveFocus();
    const tendencies = within(decision).getByRole('group', { name: '倾向体质' });
    expect(tendencies.parentElement).toBe(within(decision).getByRole('heading').parentElement);
    expect([...tendencies.querySelectorAll('.ds-relation__chip')].map((chip) => chip.textContent)).toEqual(['阳虚 倾向', '阴虚 倾向']);
    expect(tendencies.querySelectorAll('.ds-relation__chip--favorable')).toHaveLength(2);
    expect(tendencies).not.toHaveTextContent(/\d/);
    expect(decision.querySelector('.constitution-matched-types')).toBeNull();
    const parallel = screen.getByRole('region', { name: '与运气互参' });
    expect(parallel).toHaveTextContent('倾向 · 阳虚、阴虚');
    expect(parallel).toHaveTextContent('未填写');
    expect(parallel).toHaveTextContent('当前运气暂不可用');
  });

  it('shows only the year summary and current guest qi, retaining text when element dots are unavailable', () => {
    const comparison = mapBirthComparison(createBirthComparisonDto());
    const context = mapConstitutionContext(comparison.current, comparison);
    const { rerender } = render(<ConstitutionResults assessment={mapAssessment(createAssessmentDto())} context={context} />);
    const parallel = screen.getByRole('region', { name: '与运气互参' });
    expect([...parallel.querySelectorAll('dd')].map((node) => node.textContent?.replaceAll('\u202f', ' '))).toEqual([
      '平和', context.birth!.candidates[0].yearSummary, context.current.guestQiSummary,
    ]);
    expect(parallel.querySelectorAll('.ds-element__dot')).toHaveLength(2);
    rerender(<ConstitutionResults assessment={mapAssessment(createAssessmentDto())} context={{ ...context,
      current: { ...context.current, element: undefined },
      birth: { ...context.birth!, candidates: context.birth!.candidates.map((candidate) => ({ ...candidate, yearElement: undefined })) },
    }} />);
    expect(parallel.querySelectorAll('.ds-element__dot')).toHaveLength(0);
    expect(parallel).toHaveTextContent(context.current.guestQiSummary);
    expect(parallel.querySelectorAll('.ds-seg')).toHaveLength(4);
    rerender(<ConstitutionResults assessment={mapAssessment(createAssessmentDto())} context={{ ...context, birth: { ...context.birth!, candidates: [] } }} />);
    expect(parallel).toHaveTextContent('未填写');
  });

  it.each([false, true])('labels a date-only Dahan pair only when the returned YunQi years change (%s)', crossesYear => {
    const comparison = mapBirthComparison(createBirthComparisonDto());
    const first = comparison.candidates[0];
    const facts = first.learning.facts;
    const second = { ...first, label: '可能归属 2', learning: { ...first.learning,
      facts: { ...facts, summary: { ...facts.summary, year: facts.summary.year + Number(crossesYear) } },
    } };
    const context = mapConstitutionContext(comparison.current, { ...comparison, birthPrecision: 'date', ambiguous: true,
      candidates: [{ ...first, label: '可能归属 1' }, second] });
    render(<ConstitutionResults assessment={mapAssessment(createAssessmentDto())} context={context} />);
    const card = screen.getByRole('region', { name: '与运气互参' });
    expect(card.querySelectorAll('.constitution-dahan-badge')).toHaveLength(crossesYear ? 1 : 0);
    expect([...card.querySelectorAll('.constitution-candidate-prefix')].map(node => node.textContent))
      .toEqual(crossesYear ? ['交节前', '交节起'] : ['可能归属 1', '可能归属 2']);
  });

  it('shows a precise birth instant without inventing an interval or multiple candidate labels', async () => {
    const user = userEvent.setup();
    const comparison = mapBirthComparison({ ...createBirthComparisonDto(), birthPrecision: 'time' });
    render(<ConstitutionContextDetails context={mapConstitutionContext(comparison.current, comparison)} />);
    await user.click(screen.getByText('本次对照快照与候选区间'));
    const candidate = screen.getByRole('region', { name: '出生运气' });
    expect(candidate).toHaveTextContent('出生时刻：');
    expect(candidate.querySelectorAll('time')).toHaveLength(1);
    expect(candidate.querySelector('time')).toHaveTextContent(comparison.candidates[0].from.localTime.slice(5, 16).replace('T', ' '));
    expect(screen.queryByText(/所有候选共用/)).not.toBeInTheDocument();
  });

  it('shows one disclosure for the linked snapshots', () => {
    const comparison = mapBirthComparison(createBirthComparisonDto());
    render(<ConstitutionContextDetails context={mapConstitutionContext(comparison.current, comparison)} />);
    const summary = screen.getByText('本次对照快照与候选区间');
    const details = summary.closest('details')!;
    expect(details).not.toHaveAttribute('open');
    expect(document.querySelectorAll('details')).toHaveLength(1);
    expect(screen.queryByText('精确时刻')).not.toBeInTheDocument();
  });
});
