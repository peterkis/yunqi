import { memo, useCallback, useEffect, useId, useState, type Ref } from 'react';
import { Button } from '../../../components/design/Button';
import { toHumanLocalTime } from '../../../components/time/YunQiTimeDisplay';
import type { MovementViewModel } from '../presentation/map-learning';
import type { CurrentSixQiStageTuple } from '../presentation/view-model';
import { StageComparison, StageTimelineItem } from './StageTimelineItem';
import { useStageMarker } from './useStageMarker';

export type StageTimelineProps = { readonly currentStepIndex: number } & (
  | { readonly kind: 'qi'; readonly steps: CurrentSixQiStageTuple }
  | { readonly kind: 'movement'; readonly steps: readonly MovementViewModel[] }
);

export function StageTimeline(props: StageTimelineProps & { readonly prepared?: boolean }) {
  const { kind, steps, prepared = true } = props;
  const timelineId = `${kind === 'qi' ? 'sixqi' : 'movement'}-timeline-${useId()}`;
  const methods = kind === 'movement' ? [...new Set(steps.map(step => step.explanation).filter(Boolean))] : [];

  return (
    <section className="current-chronicle" data-kind={kind} aria-labelledby={`${timelineId}-title`}>
      <header className="current-chronicle__header">
        <h2 id={`${timelineId}-title`}>{kind === 'qi' ? '六气交接时间线' : '五运全表'}</h2>
        <span className="current-meta">可展开多步对比</span>
      </header>
      {prepared ? <StageTimelineControls {...props} timelineId={timelineId} /> : <>
        <p>{steps.map(step => step.tickLabel).join(' ')}</p>
        {steps.map(step => {
          const current = step.index === props.currentStepIndex;
          const variant = current ? 'compact' : 'date-only';
          return <div key={step.index}>
            {`${step.name} ${step.status.label} ${toHumanLocalTime(step.start.localTime, variant)} → ${toHumanLocalTime(step.end.localTime, variant)}`}
            {current && <>详情 <StageComparison step={step} /></>}
          </div>;
        })}
      </>}
      {methods.length > 0 && <footer className="current-stage-method" role="group" aria-labelledby={`${timelineId}-method`}>
        <strong id={`${timelineId}-method`}>推演口径</strong>
        {methods.map(text => <p key={text}>{text}</p>)}
      </footer>}
    </section>
  );
}

function StageTimelineControls(props: StageTimelineProps & { readonly timelineId: string }) {
  const marker = useStageMarker(props.currentStepIndex);
  // The marker observes visibility; unchanged rows retain their reading state.
  return <StageTimelineBody {...props} marker={marker} />;
}

type StageTimelineBodyProps = StageTimelineProps & {
  readonly marker: Ref<HTMLHeadingElement>;
  readonly timelineId: string;
};

const StageTimelineBody = memo(function StageTimelineBody({ currentStepIndex, steps, kind, marker, timelineId }: StageTimelineBodyProps) {
  const rootId = (index: number) => `${timelineId}-step-${index}`;
  // An absent step has never opened. Keep a closed step's body for its exit
  // animation and subsequent visits, including when the snapshot changes.
  const [expandedSteps, setExpandedSteps] = useState<ReadonlyMap<number, boolean | 'initial'>>(
    () => new Map([[currentStepIndex, 'initial' as const]]),
  );

  useEffect(() => {
    setExpandedSteps((current) => {
      if (current.get(currentStepIndex)) return current;
      return new Map(current).set(currentStepIndex, true);
    });
  }, [currentStepIndex]);

  const toggleStep = useCallback((index: number) => {
    setExpandedSteps(current => new Map(current).set(index, !current.get(index)));
  }, []);

  return (
    <>
      <nav className="current-stage-navigation" aria-label={kind === 'qi' ? '六气年度六阶段概览' : '五运年度五阶段概览'}>
        {steps.map(step => <Button key={step.index} variant="text"
          aria-label={`第 ${step.index} 步 ${step.name}，${step.status.label}`}
          aria-controls={rootId(step.index)}
          aria-expanded={Boolean(expandedSteps.get(step.index))}
          aria-current={step.status.code === 'current' ? 'step' : undefined}
          onClick={() => toggleStep(step.index)}>
          <span className="current-stage-navigation__point" aria-hidden="true" />
          <span className="current-stage-navigation__label">{step.tickLabel}</span>
        </Button>)}
      </nav>
      <div className="current-stage-list">
        {steps.map((step) => (
          <StageTimelineItem
            key={step.index}
            step={step}
            marker={step.status.code === 'current' ? marker : undefined}
            isExpanded={expandedSteps.get(step.index)}
            onToggle={toggleStep}
            rootId={rootId(step.index)}
          />
        ))}
      </div>
    </>
  );
});
