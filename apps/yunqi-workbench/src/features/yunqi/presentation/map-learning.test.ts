import { describe, expect, it } from 'vitest';
import { createBirthComparisonDto, createLearningDto } from '../../../test/learning-fixtures';
import { compactSourceTitle, mapBirthComparison, mapLearning } from './map-learning';

describe('learning reading context', () => {
  it('uses the API stage for the reading heading and preserves unfamiliar titles and verdicts', () => {
    const dto = createLearningDto();
    const stage = dto.facts.currentStep.name;
    const result = mapLearning({
      ...dto,
      currentQi: { ...dto.currentQi, title: `${stage} · 客主加临`, label: '相生 · 相得' },
      annualRelation: { ...dto.annualRelation, title: '另一范围 · 年度说明', label: '待核关系' },
    });
    expect(result.currentQi).toMatchObject({ scope: stage, heading: '客主加临', label: '相生 · 相得', badgeLabel: '相得', tone: 'favorable' });
    expect(result.annualRelation).toMatchObject({ scope: '全年', heading: '另一范围 · 年度说明', badgeLabel: '待核关系', tone: 'neutral' });
  });

  it.each([
    ['《黄帝内经·素问》至真要大论篇第七十四·客主逆从', '《素问·至真要大论》客主逆从'],
    ['《医宗金鉴》卷三十五·六十年运气上下相临歌', '《医宗金鉴》六十年运气上下相临歌'],
    ['《另一书目》篇名待核', '《另一书目》篇名待核'],
  ])('shortens recognized source formats without guessing the contents of %s', (full, visible) => {
    expect(compactSourceTitle(full)).toBe(visible);
  });

  it('preserves explicit DTO relations for the current movement and every list entry', () => {
    const dto = createLearningDto();
    const result = mapLearning(dto);
    for (const movement of [result.currentMovement, ...result.movements]) {
      expect(movement).not.toHaveProperty('relationStatus');
      expect(movement.relation).toEqual({ label: dto.currentMovement.relation.traditionalLabel, tone: 'favorable', explanation: '客木生主火' });
      expect(movement.hostValue).toBe('火运太过');
      expect(movement.guestValue).toBe('木运不及');
      expect(movement.hostLabel).toBe('火运太过（太徵）');
      expect(movement.guestLabel).toBe('木运不及（少角）');
    }
  });

  it('uses movement boundary labels and progress from the DTO independently of qi progress', () => {
    const dto = createLearningDto();
    const result = mapLearning({ ...dto,
      currentMovement: { ...dto.currentMovement, startLabel: '立冬后4日', endLabel: '大寒' },
      currentMovementProgress: { elapsedRatio: 0.095, remainingCalendarDays: 63, endsOnInputDate: false },
    });
    expect(result.currentMovementProgress).toEqual({ elapsedRatio: 0.095, rangeLabel: '立冬后4日 → 大寒', remainingLabel: '还有 63 天', subtitle: '立冬后4日 → 大寒 · 还有 63 天', elapsedWidth: '9.5%', elapsedLabel: '已过约 10%' });
    expect(result.facts.currentStepProgress.subtitle).toBe('小满 → 大暑 · 还有 34 天');
  });

  it('slices the movement API end clock on the last calendar day', () => {
    const dto = createLearningDto();
    const result = mapLearning({ ...dto,
      currentMovement: { ...dto.currentMovement, end: { ...dto.currentMovement.end, localTime: '2026-07-23T01:23:45.678+08:00' } },
      currentMovementProgress: { elapsedRatio: 0.999, remainingCalendarDays: 0, endsOnInputDate: true },
    });
    expect(result.currentMovementProgress.subtitle).toBe('春分后13日 → 芒种后10日 · 今日 01:23 交运');
    expect(result.currentMovementProgress.remainingLabel).toBe('今日 01:23 交运');
  });

  it('labels historical birth-period excerpts separately without changing source content', () => {
    const dto = createBirthComparisonDto();
    const result = mapBirthComparison(dto);
    expect(result.candidates[0].learning.currentPassages[0].scopeLabel).toBe('出生阶段');
    expect(result.current.currentPassages[0].scopeLabel).toBe('当前阶段');
    expect(result.candidates[0].learning.currentPassages[0].quote).toBe(dto.candidates[0].learning.currentPassages[0].quote);
    expect(dto.candidates[0].learning.currentPassages[0].scope).toBe('qi-period');
  });

  it('keeps the current view and source URLs intact', () => {
    const dto = createLearningDto();
    const result = mapLearning(dto);
    expect(result.currentPassages[0].scopeLabel).toBe('当前阶段');
    expect(result.annualPassages[0].sourceUrl).toBe(dto.annualPassages[0].sourceUrl);
    expect(result.facts.inputTime.localTime).toBe(dto.facts.input.localTime);
  });
});

it('prepares unquoted excerpts and full reading without altering raw source text or explanations', () => {
  const dto = createLearningDto();
  const longText = '原典中的连续文字与病候语境。'.repeat(10);
  const annualPassage = { ...dto.annualPassages[0], quote: `“${longText}”` };
  const mapped = mapLearning({ ...dto, annualPassages: [annualPassage], currentPassages: [{ ...dto.currentPassages[0], scope: 'unrecognized' }] });
  const passage = mapped.annualPassages[0];
  expect(passage.quote).toBe(annualPassage.quote);
  expect(passage.displayQuote).toBe(longText);
  expect(passage.fullQuote).toBe(longText);
  expect(passage.previewQuote.endsWith('……')).toBe(true);
  expect(longText.startsWith(passage.previewQuote.slice(0, -2))).toBe(true);
  expect(passage.explanation).toBe(annualPassage.explanation);
  expect(passage.source).toContain('《素问·六元正纪大论》');
  expect(mapped.currentPassages[0].scopeLabel).toBe('经典学习');
  expect(mapped.currentPassages[0].fullQuote).toBeUndefined();
  expect(mapped.currentMovement.hostElement).toBe('fire');
  expect(mapped.currentMovement.guestElement).toBe('wood');
});
