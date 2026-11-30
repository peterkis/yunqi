import { describe, expect, it } from 'vitest';
import { createLearningDto } from '../../../test/learning-fixtures';
import { mapLearning } from './map-learning';
import { mapPanelSummary } from './panel-summary';

describe('mapPanelSummary', () => {
  it('copies the visible annual summary without inventing current-stage facts', () => {
    const learning = mapLearning(createLearningDto());
    const summary = mapPanelSummary(learning.facts.summary);
    expect(summary.ganzhi).toBe(learning.facts.summary.stemBranch.ganzhi);
    expect(summary.annual).toBe(`${learning.facts.summary.suiYun.element}运${learning.facts.summary.suiYun.state}`);
    expect(summary.sitian).toBe(learning.facts.summary.sitian);
    expect(summary.zaiquan).toBe(learning.facts.summary.zaiquan);
    expect(summary).toMatchObject({ year: 2026, yearElement: 'water', sitianElement: 'fire', zaiquanElement: 'wood' });
    expect(summary.yearProgress).toBeUndefined();
    expect(summary.guestElement).toBeUndefined();
    expect(summary.stage).toBeUndefined();
    expect(summary.guestQi).toBeUndefined();
    expect(summary.relation).toBeUndefined();
  });

  it.each([0, 0.827, 0.999])('keeps the supplied year fraction %s independently of qi-stage progress', (yearElapsedRatio) => {
    const dto = createLearningDto();
    const learning = mapLearning({ ...dto, facts: { ...dto.facts, yearElapsedRatio } });
    const summary = mapPanelSummary(learning.facts.summary, { step: learning.facts.currentStep, relation: learning.currentQi });
    expect(summary).toMatchObject({ yearProgress: yearElapsedRatio, guestElement: 'fire' });
  });

  it.each([['相生 · 相得', 'favorable'], ['相得', 'favorable'], ['不和', 'adverse'], ['同五行', 'neutral'], ['顺 · 客胜主', 'favorable'], ['逆 · 臣位君', 'adverse'], ['未知', 'neutral']])('retains the API term %s and its explanation with only a visual tone', (label, tone) => {
    const dto = createLearningDto();
    const learning = mapLearning({ ...dto, currentQi: { ...dto.currentQi, label } });
    const summary = mapPanelSummary(learning.facts.summary, {
      step: learning.facts.currentStep, relation: learning.currentQi,
    });
    expect(summary.stage).toBe(learning.facts.currentStep.name);
    expect(summary.guestQi).toBe(learning.facts.currentStep.guestQi);
    expect(summary.relation).toMatchObject({ label, tone, badgeLabel: label === '相生 · 相得' ? '相得' : label, explanation: learning.currentQi.explanation });
  });
});
