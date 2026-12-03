import { useLayoutEffect, useMemo, useRef } from 'react';
import { useSessionVisible } from '../../../components/layout/SessionVisibility';
import { useMotionInFlightObserver, useMotionLevel } from '../../../providers/MotionProvider';
import { animateMotion, motionMilliseconds } from '../../../lib/motion';
import type { YunQiWheelViewModel } from '../presentation/view-model';
import { ASTROLABE, phaseRevealArc, polarPoint, segmentPath, type AstrolabeRing } from './astrolabe-geometry';

export type WheelEmphasis = 'inspected' | 'related' | 'warm' | 'quiet';

const ringPaths = { qi: Array.from({ length: ASTROLABE.qi.count }, (_, index) => segmentPath('qi', index + 1)),
  movement: Array.from({ length: ASTROLABE.movement.count }, (_, index) => segmentPath('movement', index + 1)) };
const qiLabels = Array.from({ length: ASTROLABE.qi.count }, (_, index) =>
  polarPoint((ASTROLABE.qi.inner + ASTROLABE.qi.outer) / 2, (index + .5) * 360 / ASTROLABE.qi.count));

function highlightPath(ring: AstrolabeRing, index: number) {
  return {
    d: phaseRevealArc(ring, index), pathLength: 1, strokeDasharray: 1, strokeDashoffset: 0,
    strokeWidth: ASTROLABE[ring].outer - ASTROLABE[ring].inner,
  };
}

export function YunQiWheel({ viewModel, emphasis }: {
  readonly viewModel: YunQiWheelViewModel;
  readonly emphasis?: ReadonlyMap<string, WheelEmphasis | undefined>;
}) {
  const visible = useSessionVisible();
  const level = useMotionLevel();
  const observeInFlight = useMotionInFlightObserver();
  const svgRef = useRef<SVGSVGElement>(null);
  const outgoingRef = useRef<SVGGElement>(null);
  const previous = useRef<{ qi: number; movement: number } | undefined>(undefined);
  const firstDraw = useRef<boolean | undefined>(undefined);
  const qi = viewModel.qi.find(segment => segment.status === 'current')!.index;
  const movement = viewModel.movements.find(segment => segment.status === 'current')!.index;

  useLayoutEffect(() => {
    // An in-flight current query may resolve after the user leaves this tab.
    // Reserve the first draw for a visible wheel and skip offscreen stage changes.
    if (!visible) {
      previous.current = undefined;
      if (firstDraw.current !== undefined) firstDraw.current = false;
      return;
    }
    const svg = svgRef.current!;
    const old = previous.current;
    previous.current = { qi, movement };
    if (firstDraw.current === undefined) {
      firstDraw.current = level === 'full';
      try {
        firstDraw.current = firstDraw.current && sessionStorage.getItem('yunqi-wheel-drawn') !== 'true';
        sessionStorage.setItem('yunqi-wheel-drawn', 'true');
      } catch { /* A blocked session cache never blocks rendering. */ }
    }
    if (level !== 'full') { firstDraw.current = false; return; }
    const animations: Animation[] = [];
    const remember = (animation: Animation | undefined) => { if (animation) animations.push(animation); };
    const changed = old && (old.qi !== qi || old.movement !== movement);
    if (changed) firstDraw.current = false;
    if (!firstDraw.current && !changed) return;
    if (firstDraw.current) {
      for (const path of svg.querySelectorAll('.current-wheel-reveal')) {
        remember(animateMotion(path, level, [{ strokeDashoffset: '1' }, { strokeDashoffset: '0' }], '--motion-emphasis', '--ease-standard'));
      }
    } else if (changed) {
      for (const [ring, before, after] of [
        ['qi', old.qi, qi],
        ['movement', old.movement, movement],
      ] as const) {
        if (before === after) continue;
        const shape = highlightPath(ring, before);
        const ghost = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        ghost.setAttribute('d', shape.d);
        ghost.setAttribute('stroke-width', String(shape.strokeWidth));
        ghost.setAttribute('fill', 'none');
        ghost.style.stroke = ring === 'qi' ? 'var(--fusion-qi-active)' : 'var(--fusion-movement-active)';
        ghost.setAttribute('data-outgoing', ring);
        outgoingRef.current!.append(ghost);
        remember(animateMotion(ghost, level, [{ opacity: 1 }, { opacity: 0 }], '--motion-fast', '--ease-linear', 'forwards'));
        remember(animateMotion(svg.querySelector(`[data-ring="${ring}"] .is-current .current-wheel-reveal`), level,
          [{ opacity: 0 }, { opacity: 1 }], '--motion-base'));
      }
    }
    const duration = motionMilliseconds(svg, firstDraw.current ? '--motion-emphasis' : '--motion-fast');
    const timer = setTimeout(() => { firstDraw.current = false; outgoingRef.current?.replaceChildren(); }, duration);
    const probe = firstDraw.current && animations.length > 0
      ? observeInFlight?.(duration || 320)
      : undefined;
    return () => {
      clearTimeout(timer);
      probe?.cancel();
      for (const animation of animations) animation.cancel();
      outgoingRef.current?.replaceChildren();
    };
  }, [visible, qi, movement, level, observeInFlight]);

  // Retain the drawing while visibility and motion hooks keep their lifecycle.
  return useMemo(() => <div className="current-year-wheel">
    <svg ref={svgRef} viewBox="0 0 240 240" role="img" aria-label={viewModel.label}>
      {(['qi', 'movement'] as const).map(ring => <g data-ring={ring} key={ring} aria-hidden="true">
        {(ring === 'qi' ? viewModel.qi : viewModel.movements).map(segment => {
          const current = segment.status === 'current';
          const center = qiLabels[segment.index - 1];
          const tickLabel = ring === 'qi' ? viewModel.qi[segment.index - 1]?.tickLabel : undefined;
          return <g key={segment.index} className={'fusion-sector is-' + segment.status} data-index={segment.index}
            data-emphasis={emphasis?.get(ring + '-' + segment.index)}>
            <path d={ringPaths[ring][segment.index - 1]} className="fusion-sector__shape" />
            {current && <path className="current-wheel-reveal" {...highlightPath(ring, segment.index)} />}
            {center && tickLabel && <text x={center.x} y={center.y}
              textAnchor="middle" dominantBaseline="central" className="current-year-wheel__tick">{tickLabel}</text>}
          </g>;
        })}
      </g>)}
      <g ref={outgoingRef} aria-hidden="true" />
    </svg>
    <div className="current-year-heading">
      <h3>{viewModel.ganzhi}</h3>
      <p>{viewModel.annualLabel}</p>
    </div>
  </div>, [viewModel, emphasis]);
}

export function YunQiWheelLegend() {
  return <div className="current-year-wheel__legend">
    <span><span className="current-year-wheel__key current-year-wheel__key--qi" aria-hidden="true" />外环 · 六步气</span>
    <span><span className="current-year-wheel__key current-year-wheel__key--movement" aria-hidden="true" />内环 · 五步运</span>
  </div>;
}
