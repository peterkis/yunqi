import { describe, expect, it } from 'vitest';
import { createLearningDto } from '../../../test/learning-fixtures';
import { mapLearning } from './map-learning';
import {
  isAtmosphereRelated, mapCurrentAtmosphere, SHICHEN_PREVIEWS, shichenForLocalTime, shichenForPreview,
} from './current-atmosphere';

// Synthetic presentation matrix: values deliberately need not form a valid
// calendar. The UI must copy the supplied facts, never infer or repair them.
function completeLearning() {
  const dto = createLearningDto();
  return mapLearning({ ...dto, movements: Array.from({ length: 5 }, (_, position) => ({
    ...dto.currentMovement, index: position + 1,
    name: ['初运', '二之运', '三之运', '四之运', '终运'][position],
  })) });
}

describe('service-clock shichen presentation', () => {
  it.each([
    [0, '子'], [1, '丑'], [2, '丑'], [3, '寅'], [4, '寅'], [5, '卯'],
    [6, '卯'], [7, '辰'], [8, '辰'], [9, '巳'], [10, '巳'], [11, '午'],
    [12, '午'], [13, '未'], [14, '未'], [15, '申'], [16, '申'], [17, '酉'],
    [18, '酉'], [19, '戌'], [20, '戌'], [21, '亥'], [22, '亥'], [23, '子'],
  ])('reads API hour %s as %s without a machine clock', (hour, branch) => {
    expect(shichenForLocalTime(`2026-12-02T${String(hour).padStart(2, '0')}:00:00+08:00`)?.branch).toBe(branch);
  });

  it.each(['', 'not a clock', '2026-12-02', '2026-12-02T24:00:00+08:00', '2026-12-02T-1:00:00+08:00'])('does not invent a time for %s', (input) => {
    expect(shichenForLocalTime(input)).toBeUndefined();
  });

  it('keeps preview selection separate and immediately reads the next service snapshot', () => {
    const learning = completeLearning();
    const before = JSON.stringify(learning);
    const live = mapCurrentAtmosphere(learning);
    expect(live.shichen?.branch).toBe('午');
    expect(SHICHEN_PREVIEWS.map(branch => shichenForPreview(branch).label)).toEqual(['巳时', '午时', '申时', '亥时']);
    expect(shichenForPreview('亥')).toMatchObject({ tint: 'night', timeRange: '21:00–23:00' });
    expect(mapCurrentAtmosphere(learning).shichen).toEqual(live.shichen);
    const refreshed = mapCurrentAtmosphere({ ...learning, facts: { ...learning.facts,
      inputTime: { ...learning.facts.inputTime, localTime: '2026-12-02T15:00:00.001+08:00' } } });
    expect(refreshed.shichen?.branch).toBe('申');
    expect(JSON.stringify(learning)).toBe(before);
  });
});

describe('annual wheel facts and semantic identity', () => {
  it('projects all supplied stages and keeps host, guest, progress and time roles distinct', () => {
    const learning = completeLearning();
    const mapped = mapCurrentAtmosphere(learning);
    expect(mapped.qi).toHaveLength(6);
    expect(mapped.movements).toHaveLength(5);
    expect(mapped.qi[2]).toMatchObject({
      id: 'year:2026:qi:3', kind: 'qi', name: '三之气', status: 'current',
      rangeLabel: '05-21 → 07-23', host: { label: '主气', value: '少阳相火' },
      guest: { label: '客气', value: '少阳相火' }, elapsedRatio: 0.47, remainingLabel: '还有 34 天',
    });
    expect(mapped.qi[2].start).toEqual(learning.facts.timeline[2].start);
    expect(mapped.qi[2].end).toEqual(learning.facts.timeline[2].end);
    expect(mapped.movements[1]).toMatchObject({
      kind: 'movement', status: 'current', name: '二之运',
      host: { label: '主运', value: '火运太过', element: 'fire' },
      guest: { label: '客运', value: '木运不及', element: 'wood' },
      elapsedRatio: 0.47, remainingLabel: '还有 34 天',
    });
    expect(mapped.qi[0].elapsedRatio).toBeUndefined();
    expect(mapped.movements[4].remainingLabel).toBeUndefined();
  });

  it.each([0, 1 / 6, 1])('keeps precise current qi %s and independent movement progress', (elapsedRatio) => {
    const learning = completeLearning();
    const mapped = mapCurrentAtmosphere({ ...learning,
      facts: { ...learning.facts, currentStepProgress: { ...learning.facts.currentStepProgress, elapsedRatio } },
      currentMovementProgress: { ...learning.currentMovementProgress, elapsedRatio: 0.9 },
    });
    expect(mapped.qi[2].elapsedRatio).toBe(elapsedRatio);
    expect(mapped.movements[1].elapsedRatio).toBe(0.9);
  });

  it('links annual relation endpoints, their repeated qi display, and the current cards', () => {
    const { qi, movements, resonance: r } = mapCurrentAtmosphere(completeLearning());
    expect(isAtmosphereRelated(r.annualRelation, r.annualMovement)).toBe(true);
    expect(isAtmosphereRelated(r.annualRelation, r.sitian)).toBe(true);
    expect(isAtmosphereRelated(r.annualRelation, r.zaiquan)).toBe(false);
    expect(isAtmosphereRelated(r.sitian, qi[2].binding)).toBe(true);
    expect(isAtmosphereRelated(r.zaiquan, qi[5].binding)).toBe(true);
    expect(isAtmosphereRelated(r.currentQi, qi[2].binding)).toBe(true);
    expect(isAtmosphereRelated(r.currentMovement, movements[1].binding)).toBe(true);
    expect(isAtmosphereRelated(r.annualMovement, r.wheel)).toBe(true);
    expect(isAtmosphereRelated(r.annualRelation, r.wheel)).toBe(true);
    expect(isAtmosphereRelated(r.wheel, qi[2].binding)).toBe(true);
    expect(isAtmosphereRelated(r.wheel, movements[1].binding)).toBe(true);
    expect(isAtmosphereRelated(r.wheel, qi[1].binding)).toBe(false);
    expect(isAtmosphereRelated(undefined, r.wheel)).toBe(false);
  });

  it('does not confuse equal five-element colors with the same entity', () => {
    const learning = completeLearning();
    const { qi, movements, resonance: r } = mapCurrentAtmosphere(learning);
    // Different guest fields happen to have the same wood pigment in this fixture.
    expect(qi[5].element).toBe(movements[1].element);
    expect(isAtmosphereRelated(qi[5].binding, movements[1].binding)).toBe(false);
    expect(isAtmosphereRelated(r.annualMovement, qi[4].binding)).toBe(false);
  });

  it('declines third/sixth links when the supplied identity is different', () => {
    const learning = completeLearning();
    const result = mapCurrentAtmosphere({ ...learning, facts: { ...learning.facts,
      summary: { ...learning.facts.summary, sitian: '太阳寒水', zaiquan: '少阴君火' } } });
    expect(isAtmosphereRelated(result.resonance.sitian, result.qi[2].binding)).toBe(false);
    expect(isAtmosphereRelated(result.resonance.zaiquan, result.qi[5].binding)).toBe(false);
  });

  it('uses the new supplied year and phase identities without retaining a demo-year graph', () => {
    const learning = completeLearning();
    const original = mapCurrentAtmosphere(learning);
    const next = mapCurrentAtmosphere({ ...learning,
      facts: { ...learning.facts, summary: { ...learning.facts.summary, year: 2024 },
        currentStep: learning.facts.timeline[5] },
      currentMovement: learning.movements[4],
    });
    expect(next.resonance.currentQi.id).toBe('year:2024:qi:6');
    expect(next.resonance.currentMovement.id).toBe('year:2024:movement:5');
    expect(isAtmosphereRelated(next.resonance.wheel, next.qi[5].binding)).toBe(true);
    expect(isAtmosphereRelated(next.resonance.wheel, next.movements[4].binding)).toBe(true);
    expect(isAtmosphereRelated(next.resonance.wheel, next.qi[2].binding)).toBe(false);
    expect(isAtmosphereRelated(original.resonance.annualMovement, next.resonance.annualMovement)).toBe(false);
    expect(next.qi[5].guest.value).toBe(learning.facts.timeline[5].guestQi);
  });
});
