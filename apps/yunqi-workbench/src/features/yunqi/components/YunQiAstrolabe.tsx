import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { LearningViewModel } from '../presentation/map-learning';
import { useParticleAvoidance } from '../hooks/useParticleAvoidance';
import { AtmosphereBreath, AtmosphereOrbit, AtmosphereParticles } from './AtmosphereDecorations';
import { ShichenPreviews } from './AtmosphereControls';
import { useCurrentAtmosphere } from './CurrentAtmosphere';
import { segmentClip, segmentPath } from './astrolabe-geometry';
import { YunQiWheel } from './YunQiWheel';

export function YunQiAstrolabe({ learning }: { readonly learning: LearningViewModel }) {
  const atmosphere = useCurrentAtmosphere()!;
  const rootRef = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const segments = [...atmosphere.model.qi, ...atmosphere.model.movements];
  const [tabStop, setTabStop] = useState(() => Math.max(0, segments.findIndex(segment => segment.kind === 'qi' && segment.status === 'current')));
  const descriptionId = useId();
  const selected = segments.find(segment => segment.id === atmosphere.active?.id);
  useParticleAvoidance(rootRef, { enabled: atmosphere.config.particles && atmosphere.level === 'full', paused: !atmosphere.awake, revision: atmosphere.amplitude });

  function inspectByKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown': next = (index + 1) % segments.length; break;
      case 'ArrowLeft':
      case 'ArrowUp': next = (index + segments.length - 1) % segments.length; break;
      case 'Home': next = 0; break;
      case 'End': next = segments.length - 1; break;
      case 'Escape':
        event.preventDefault();
        rootRef.current?.focus({ preventScroll: true });
        return;
      default: return;
    }
    event.preventDefault();
    setTabStop(next);
    buttons.current[next]?.focus({ preventScroll: true });
  }

  if (atmosphere.mode === '0') return <YunQiWheel viewModel={learning.annualWheel} staticMode />;
  return <div className="fusion-astrolabe-layout">
    <ShichenPreviews />
    <div ref={rootRef} className="fusion-astrolabe" tabIndex={-1} role="group" aria-label="全年气运速读"
      data-inspecting={Boolean(selected)} data-atmosphere-binding={atmosphere.model.resonance.wheel.id}>
      <AtmosphereBreath />
      <YunQiWheel viewModel={learning.annualWheel} />
      <AtmosphereOrbit />
      <AtmosphereParticles />
      <svg className="fusion-resonance-canvas" viewBox="0 0 240 240" aria-hidden="true">
        {segments.filter(segment => selected?.id === segment.id || atmosphere.related(segment.binding)).map(segment =>
          <path key={segment.id} data-element={segment.element} data-kind={segment.kind} data-index={segment.index} data-selected={selected?.id === segment.id}
            d={segmentPath(segment.kind, segment.index)} />)}
      </svg>
      <div className="fusion-ring-controls">
        {segments.map((segment, index) => <button type="button" key={segment.id}
          ref={node => { buttons.current[index] = node; }} className="fusion-ring-hit"
          data-kind={segment.kind} data-index={segment.index} data-atmosphere-binding={segment.id}
          data-resonance={atmosphere.config.resonance && atmosphere.active ? atmosphere.related(segment.binding) ? 'related' : 'quiet' : undefined}
          style={{ clipPath: segmentClip(segment.kind, segment.index) }}
          aria-label={(segment.kind === 'qi' ? '六气 · ' : '五运 · ') + segment.name + '，' + segment.statusLabel + '，' + segment.rangeLabel
            + '，' + segment.host.label + segment.host.value + '，' + segment.guest.label + segment.guest.value}
          aria-describedby={descriptionId} tabIndex={index === tabStop ? 0 : -1}
          onFocus={() => setTabStop(index)} onKeyDown={event => inspectByKey(event, index)}
          onClick={event => event.currentTarget.focus({ preventScroll: true })} />)}
      </div>
      {selected && <div className="fusion-readout" aria-live="polite">
        <h3>{selected.name}</h3>
        <p>{selected.host.label} · {selected.host.value}</p>
        <p>{selected.guest.label} · {selected.guest.value}</p>
        <span>{selected.statusLabel}</span>
      </div>}
      <div className="fusion-inspection-caption" id={descriptionId}>
        {selected
          ? <span>{selected.rangeLabel}{selected.remainingLabel ? ' · ' + selected.remainingLabel : ''}</span>
          : <span>{learning.facts.currentStep.name} · {learning.facts.currentStepProgress.remainingLabel}</span>}
        <span className="visually-hidden">方向键逐段速读，Home 到首气，End 到终运，Escape 返回盘心。完整交接时刻见其余阶段。</span>
      </div>
    </div>
  </div>;
}
