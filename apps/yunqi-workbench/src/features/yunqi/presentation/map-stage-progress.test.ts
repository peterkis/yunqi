import { describe, expect, it } from 'vitest';
import { mapStageProgress } from './map-stage-progress';

const boundary = {
  startLabel: '服务端起点',
  endLabel: '服务端终点',
  endLocalTime: '2027-01-20T03:04:05+08:00',
  transition: '交气' as const,
};

describe('stage progress for precise orbital markers', () => {
  it.each([0, 1 / 6, 0.000001, 0.999999, 1])('preserves the API ratio %s without a visual endpoint inset', (elapsedRatio) => {
    const result = mapStageProgress({ elapsedRatio, remainingCalendarDays: 50, endsOnInputDate: false }, boundary);
    expect(result.elapsedRatio).toBe(elapsedRatio);
    expect(result.elapsedWidth).toBe(`${elapsedRatio * 100}%`);
    expect(result.remainingLabel).toBe('还有 50 天');
  });

  it('keeps the API countdown independent of the ratio and calendar interval', () => {
    const result = mapStageProgress({ elapsedRatio: 0.01, remainingCalendarDays: 0, endsOnInputDate: true }, boundary);
    expect(result.elapsedRatio).toBe(0.01);
    expect(result.rangeLabel).toBe('服务端起点 → 服务端终点');
    expect(result.remainingLabel).toBe('今日 03:04 交气');
  });
});
