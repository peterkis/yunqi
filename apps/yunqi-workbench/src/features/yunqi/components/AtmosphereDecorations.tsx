import { useMemo, type CSSProperties } from 'react';
import { ASTROLABE, phasePoint, polarPoint } from './astrolabe-geometry';
import { useCurrentAtmosphere } from './CurrentAtmosphere';

export function AtmosphereBreath() {
  const atmosphere = useCurrentAtmosphere()!;
  if (!atmosphere.config.breath) return null;
  return <div className="fusion-breath-field" aria-hidden="true">
    <span className="fusion-breath fusion-breath--primary fusion-loop" />
    <span className="fusion-breath fusion-breath--secondary fusion-loop" />
  </div>;
}

export function AtmosphereParticles() {
  const atmosphere = useCurrentAtmosphere()!;
  if (!atmosphere.config.particles) return null;
  return <div className="fusion-particles" aria-hidden="true">
    {Array.from({ length: ASTROLABE.particles }, (_, index) => <span className="fusion-particle-track fusion-loop" key={index}
      style={{ '--particle-index': index, '--particle-x': ((index * 37 + 7) % 100) + '%',
        '--particle-delay-ratio': -((index * 13 + 3) % 20) / 20 } as CSSProperties}>
      <span className="fusion-particle" />
    </span>)}
  </div>;
}

export function AtmosphereOrbit() {
  const { model, config: { orbit } } = useCurrentAtmosphere()!;
  // Awake, amplitude and active ownership only change inherited presentation.
  return useMemo(() => orbit ? <svg className="fusion-orbit-canvas" viewBox="0 0 240 240" aria-hidden="true">
    <g className="fusion-orbit fusion-loop">
      {Array.from({ length: ASTROLABE.ticks }, (_, index) => {
        const inner = polarPoint(index % 4 === 0 ? ASTROLABE.tickMajorInner : ASTROLABE.tickInner, index * 360 / ASTROLABE.ticks);
        const outer = polarPoint(ASTROLABE.tickOuter, index * 360 / ASTROLABE.ticks);
        return <line className="fusion-solar-tick" key={index} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} />;
      })}
    </g>
    {[...model.qi, ...model.movements].filter(segment => segment.status === 'current').map(segment => {
      const point = phasePoint(segment.kind, segment.index, segment.elapsedRatio ?? 0);
      return <g key={segment.id} data-element={segment.element}>
        <circle className="fusion-progress-pulse fusion-loop" cx={point.x} cy={point.y}
          style={{ transformOrigin: point.x + 'px ' + point.y + 'px' }} />
        <circle className="fusion-progress-dot" data-kind={segment.kind} data-progress={segment.elapsedRatio}
          cx={point.x} cy={point.y} />
      </g>;
    })}
  </svg> : null, [orbit, model]);
}
