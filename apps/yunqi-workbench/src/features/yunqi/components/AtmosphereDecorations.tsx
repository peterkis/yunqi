import { useMemo } from 'react';
import { ASTROLABE, phasePoint, phaseProgressArc, polarPoint } from './astrolabe-geometry';
import { useCurrentAtmosphere } from './CurrentAtmosphere';

export function AtmosphereBreath() {
  return <div className="fusion-breath-field" aria-hidden="true">
    <span className="fusion-breath fusion-breath--primary fusion-loop" />
    <span className="fusion-breath fusion-breath--secondary fusion-loop" />
  </div>;
}

const orbitTicks = Array.from({ length: ASTROLABE.ticks }, (_, index) => {
  const major = index % 4 === 0;
  const degrees = index * 360 / ASTROLABE.ticks;
  const inner = polarPoint(major ? ASTROLABE.tickMajorInner : ASTROLABE.tickInner, degrees);
  const outer = polarPoint(major ? ASTROLABE.tickMajorOuter : ASTROLABE.tickOuter, degrees);
  return <line className="fusion-solar-tick" key={index} data-major={major} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} />;
});

export function AtmosphereOrbit() {
  const { model } = useCurrentAtmosphere()!;
  return useMemo(() => <svg className="fusion-orbit-canvas" viewBox="0 0 240 240" aria-hidden="true">
    <g className="fusion-orbit fusion-loop">
      <circle className="fusion-orbit-track" cx={ASTROLABE.center} cy={ASTROLABE.center} r={ASTROLABE.track} />
      {orbitTicks}
    </g>
    {[...model.qi, ...model.movements].filter(segment => segment.status === 'current').map(segment => {
      const ratio = segment.elapsedRatio ?? 0;
      const point = phasePoint(segment.kind, segment.index, ratio);
      const progress = phaseProgressArc(segment.kind, segment.index, ratio);
      return <g key={segment.id} data-kind={segment.kind}>
        {progress && <path className="fusion-progress-arc" d={progress} />}
        <circle className="fusion-progress-pulse fusion-loop" cx={point.x} cy={point.y}
          style={{ transformOrigin: point.x + 'px ' + point.y + 'px' }} />
        <circle className="fusion-progress-dot" data-kind={segment.kind} data-progress={segment.elapsedRatio}
          cx={point.x} cy={point.y} />
      </g>;
    })}
  </svg>, [model]);
}
