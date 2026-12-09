import { describe, expect, it } from 'vitest';
import { createAssessmentDto } from '../../../test/learning-fixtures';
import { mapAssessment } from './map-constitution';

type Status = 'yes' | 'tendency' | 'basically' | 'no';

// Synthetic API decisions exercise text projection, not clinical/scoring validation.
function recordFor(states: Readonly<Record<string, Status>>, scores: Readonly<Record<string, number>> = {}) {
  const dto = createAssessmentDto();
  return mapAssessment({ ...dto,
    matchedTypes: dto.results.filter(result => states[result.id] === 'yes').map(result => result.id),
    tendencyTypes: dto.results.filter(result => states[result.id] === 'tendency').map(result => result.id),
    results: dto.results.map(result => ({ ...result, status: states[result.id] ?? 'no', score: scores[result.id] ?? 0 })),
  }).recordText;
}

describe('constitution medical-record text', () => {
  it.each([
    [{ balanced: 'yes' }, '平和质。'],
    [{ balanced: 'basically', qi_deficiency: 'tendency' }, '基本是平和质；有气虚质倾向。'],
    [{ balanced: 'basically' }, '基本是平和质。'],
    [{ qi_deficiency: 'yes' }, '气虚质。'],
    [{ qi_deficiency: 'yes', phlegm_dampness: 'tendency', qi_stagnation: 'tendency' }, '气虚质；有痰湿质、气郁质倾向。'],
    [{ qi_deficiency: 'yes', yang_deficiency: 'yes', blood_stasis: 'yes' }, '气虚质、阳虚质、血瘀质（兼夹）。'],
    [{ qi_deficiency: 'yes', yang_deficiency: 'yes', phlegm_dampness: 'tendency' }, '气虚质、阳虚质（兼夹）；有痰湿质倾向。'],
    [{ qi_deficiency: 'tendency', yang_deficiency: 'tendency' }, '未达明确体质类型判定条件；有气虚质、阳虚质倾向。'],
    [{}, '未达明确体质类型判定条件。'],
  ] satisfies readonly [Readonly<Record<string, Status>>, string][])('preserves API decisions for %j', (states, conclusion) => {
    expect(recordFor(states)).toBe(`中医体质测评（GB/T 46939-2025）提示：${conclusion}`);
  });

  it('keeps every coexisting type including tied leaders, without inventing a primary constitution', () => {
    const text = recordFor({ qi_deficiency: 'yes', yang_deficiency: 'yes', yin_deficiency: 'yes', blood_stasis: 'yes', phlegm_dampness: 'tendency' },
      { qi_deficiency: 75, yang_deficiency: 75, yin_deficiency: 50, blood_stasis: 83.33333333333333, phlegm_dampness: 33.33333333333333 });
    expect(text).toBe('中医体质测评（GB/T 46939-2025）提示：血瘀质、气虚质、阳虚质、阴虚质（兼夹）；有痰湿质倾向。');
    expect(text).not.toMatch(/为主|主证|诊断|已确认|先天|当下|\n/);
  });

  it('never reclassifies from scores or copies a shortened tendency count', () => {
    const text = recordFor({ qi_deficiency: 'yes', yang_deficiency: 'tendency', yin_deficiency: 'tendency', phlegm_dampness: 'tendency', special_diathesis: 'tendency' },
      { qi_deficiency: 1, yang_deficiency: 99, yin_deficiency: 99, phlegm_dampness: 99, special_diathesis: 99 });
    expect(text).toBe('中医体质测评（GB/T 46939-2025）提示：气虚质；有阳虚质、阴虚质、痰湿质、特禀质倾向。');
  });

  it('does not label a different questionnaire as the current national standard', () => {
    expect(mapAssessment({ ...createAssessmentDto(), questionnaireId: 'another-questionnaire' }).recordText)
      .toBe('中医体质测评（another-questionnaire）提示：平和质。');
  });
});
