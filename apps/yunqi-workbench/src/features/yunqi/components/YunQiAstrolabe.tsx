import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ElementDot } from '../../../components/design/ElementDot';
import type { LearningViewModel } from '../presentation/map-learning';
import { isAtmosphereRelated, type AtmosphereBinding, type AtmosphereSegment, type CurrentAtmosphereViewModel } from '../presentation/current-atmosphere';
import { AtmosphereBreath, AtmosphereOrbit } from './AtmosphereDecorations';
import { useCurrentAtmosphere } from './CurrentAtmosphere';
import { segmentClip } from './astrolabe-geometry';
import { YunQiWheel, YunQiWheelLegend, type WheelEmphasis } from './YunQiWheel';

function segmentEmphasis(segment: AtmosphereSegment, active: AtmosphereBinding | undefined,
  selected: AtmosphereSegment | undefined, model: CurrentAtmosphereViewModel): WheelEmphasis | undefined {
  if (selected) return segment.id === selected.id ? 'inspected' : undefined;
  if (!active) return undefined;

  const { annualMovement, annualRelation } = model.resonance;
  // An annual movement reading highlights the year's movement ring as a group.
  // The annual relationship additionally points to the supplied current step.
  const movementScope = segment.kind === 'movement' && (
    active.id === annualMovement.id || (active.id === annualRelation.id && segment.status === 'current')
  );
  if (!movementScope && !isAtmosphereRelated(active, segment.binding)) return 'quiet';
  return segment.kind === 'qi' && segment.element === 'fire' ? 'warm' : 'related';
}

function TooltipValue({ role, value }: { readonly role: '主' | '客'; readonly value: AtmosphereSegment['host'] }) {
  return <span className="fusion-dial-tooltip__value">
    {role}{value.element ? <ElementDot element={value.element} label={value.value} compact /> : <span>{value.value}</span>}
  </span>;
}

export function YunQiAstrolabe({ learning }: { readonly learning: LearningViewModel }) {
  const { model, active, inspectingRing } = useCurrentAtmosphere()!;
  const rootRef = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const segments = useMemo(() => [...model.qi, ...model.movements], [model]);
  const [tabStop, setTabStop] = useState(() => Math.max(0, segments.findIndex(segment => segment.kind === 'qi' && segment.status === 'current')));
  const descriptionId = useId();
  const selected = inspectingRing ? segments.find(segment => segment.id === active?.id) : undefined;
  const emphasis = useMemo(() => new Map(segments.map(segment => [
    segment.kind + '-' + segment.index, segmentEmphasis(segment, active, selected, model),
  ])), [segments, active, selected, model]);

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

  return <div ref={rootRef} className="fusion-astrolabe" tabIndex={-1} role="group" aria-label="全年气运速读">
    <div className="fusion-dial">
      <AtmosphereBreath />
      <YunQiWheel viewModel={learning.annualWheel} emphasis={emphasis} />
      <AtmosphereOrbit />
      <div className="fusion-ring-controls">
        {segments.map((segment, index) => <button type="button" key={segment.id}
          ref={node => { buttons.current[index] = node; }} className="fusion-ring-hit"
          data-kind={segment.kind} data-index={segment.index} data-atmosphere-binding={segment.id}
          style={{ clipPath: segmentClip(segment.kind, segment.index) }}
          aria-label={(segment.kind === 'qi' ? '六气 · ' : '五运 · ') + segment.name + '，' + segment.statusLabel + '，' + segment.rangeLabel
            + '，' + segment.host.label + segment.host.value + '，' + segment.guest.label + segment.guest.value}
          aria-describedby={descriptionId} tabIndex={index === tabStop ? 0 : -1}
          onFocus={() => setTabStop(index)} onKeyDown={event => inspectByKey(event, index)}
          onClick={event => event.currentTarget.focus({ preventScroll: true })} />)}
      </div>
      {selected && <div className="fusion-dial-tooltip" role="tooltip" data-atmosphere-binding={selected.id}>
        <span className="fusion-dial-tooltip__text">
          <span className="fusion-dial-tooltip__group"><span className="fusion-dial-tooltip__phase">{selected.name}</span> · {selected.rangeLabel}</span>{' '}
          <span className="fusion-dial-tooltip__group"><TooltipValue role="主" value={selected.host} /> · <TooltipValue role="客" value={selected.guest} /></span>
        </span>
      </div>}
    </div>
    <div className="fusion-inspection-caption" aria-live="polite">{inspectingRing ? undefined : active?.caption}</div>
    <YunQiWheelLegend />
    <span className="visually-hidden" id={descriptionId}>方向键逐段速读，Home 到首气，End 到终运，Escape 返回盘心。完整交接时刻见其余阶段。</span>
  </div>;
}
