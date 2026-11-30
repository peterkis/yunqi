import { useLayoutEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../../../components/design/Button';
import { YUNQI_YEAR_OPTIONS, YUNQI_YEAR_RANGE } from '../../../../lib/yunqi-year-range';
import { useMotionLevel } from '../../../../providers/MotionProvider';

export interface YearSelectorProps {
  readonly selectedYear?: number;
}

function YearValue({ value }: { readonly value: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const level = useMotionLevel();
  useLayoutEffect(() => {
    const label = ref.current;
    if (!label) return;
    if (!label.textContent || label.textContent === value || level !== 'full' || !label.animate) {
      label.textContent = value;
      return;
    }
    // The native select always exposes the committed value. Only its painted
    // copy changes here, using one text node so years cannot overlap.
    let animation = label.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, fill: 'forwards' });
    animation.onfinish = () => {
      label.textContent = value;
      animation.cancel();
      animation = label.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 100, delay: 20, fill: 'backwards' });
    };
    return () => {
      animation.onfinish = null;
      animation.cancel();
    };
  }, [value, level]);
  return <span aria-hidden="true" ref={ref} className="drilldown-year-selector__value num" />;
}

export function YearSelector({ selectedYear }: YearSelectorProps) {
  const navigate = useNavigate();

  return (
    <div className="drilldown-year-navigation">
      <label className="drilldown-year-selector">
        <span>分析年份</span>
        <span className="drilldown-year-selector__control">
          <select
            className="num"
            aria-label="分析年份"
            value={selectedYear?.toString() ?? ''}
            onChange={(event) => {
              const value = event.currentTarget.value;
              navigate(value ? `/yunqi/year/${value}` : '/yunqi/year');
            }}
          >
            <option value="">选择年份</option>
            {YUNQI_YEAR_OPTIONS.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
          <YearValue value={selectedYear?.toString() ?? '选择年份'} />
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" /></svg>
        </span>
      </label>
      <div className="drilldown-year-navigation__steps" aria-label="相邻年份">
        <Button variant="secondary"
          type="button"
          disabled={selectedYear === undefined || selectedYear <= YUNQI_YEAR_RANGE.min}
          onClick={() => selectedYear !== undefined && navigate(`/yunqi/year/${selectedYear - 1}`)}
        >上一年</Button>
        <Button variant="secondary"
          type="button"
          disabled={selectedYear === undefined || selectedYear >= YUNQI_YEAR_RANGE.max}
          onClick={() => selectedYear !== undefined && navigate(`/yunqi/year/${selectedYear + 1}`)}
        >下一年</Button>
      </div>
      <p className="drilldown-meta num">支持 {YUNQI_YEAR_RANGE.min}–{YUNQI_YEAR_RANGE.max} 运气年</p>
    </div>
  );
}
