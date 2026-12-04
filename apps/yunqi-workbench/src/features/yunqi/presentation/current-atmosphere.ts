import type { LearningViewModel } from './map-learning';
import type { ElementKind, StageProgressViewModel, YunQiStageStatusCode, YunQiTimeViewModel } from './view-model';

export interface AtmosphereBinding {
  readonly id: string;
  readonly entityIds: readonly string[];
  readonly element: ElementKind | undefined;
  readonly caption?: string;
}

export interface AtmosphereSegment {
  readonly id: string;
  readonly kind: 'qi' | 'movement';
  readonly index: number;
  readonly name: string;
  readonly tickLabel: string;
  readonly status: YunQiStageStatusCode;
  readonly statusLabel: string;
  readonly rangeLabel: string;
  readonly start: YunQiTimeViewModel;
  readonly end: YunQiTimeViewModel;
  readonly host: { readonly label: string; readonly value: string; readonly element: ElementKind | undefined };
  readonly guest: { readonly label: string; readonly value: string; readonly element: ElementKind | undefined };
  readonly element: ElementKind | undefined;
  readonly binding: AtmosphereBinding;
  readonly remainingLabel: string | undefined;
  readonly elapsedRatio: number | undefined;
  readonly elapsedLabel: string | undefined;
}

export interface CurrentAtmosphereViewModel {
  readonly qi: readonly AtmosphereSegment[];
  readonly movements: readonly AtmosphereSegment[];
  readonly resonance: {
    readonly annualMovement: AtmosphereBinding;
    readonly sitian: AtmosphereBinding;
    readonly zaiquan: AtmosphereBinding;
    readonly annualRelation: AtmosphereBinding;
    readonly currentQi: AtmosphereBinding;
    readonly currentMovement: AtmosphereBinding;
  };
}

function stageBinding(year: number, kind: 'qi' | 'movement', index: number, element: ElementKind | undefined): AtmosphereBinding {
  const id = `year:${year}:${kind}:${index}`;
  return { id, entityIds: [id, `${id}:host`, `${id}:guest`], element };
}

function progressFields(progress: StageProgressViewModel | undefined) {
  return { elapsedRatio: progress?.elapsedRatio, elapsedLabel: progress?.elapsedLabel, remainingLabel: progress?.remainingLabel };
}

/** Resolve repeated DTO identities and explicit relation endpoints only.
 * Equal five-element colors are never evidence of a business relationship. */
export function mapCurrentAtmosphere(learning: LearningViewModel): CurrentAtmosphereViewModel {
  const { facts, currentMovement } = learning;
  const year = facts.summary.year;
  const qi = facts.timeline.map((step, index): AtmosphereSegment => {
    const binding = stageBinding(year, 'qi', step.index, step.guestElement);
    return { id: binding.id, kind: 'qi', index: step.index, name: step.name, tickLabel: step.tickLabel,
      status: step.status.code, statusLabel: step.status.label, start: step.start, end: step.end,
      rangeLabel: learning.annualWheel.qi[index]!.rangeLabel, element: step.guestElement, binding,
      host: { label: '主气', value: step.hostQi, element: step.hostElement },
      guest: { label: '客气', value: step.guestQi, element: step.guestElement },
      ...progressFields(step.status.code === 'current' ? facts.currentStepProgress : undefined) };
  });
  const movements = learning.movements.map((step): AtmosphereSegment => {
    const binding = stageBinding(year, 'movement', step.index, step.guestElement);
    return { id: binding.id, kind: 'movement', index: step.index, name: step.name, tickLabel: step.tickLabel,
      status: step.status.code, statusLabel: step.status.label, start: step.start, end: step.end,
      rangeLabel: step.rangeLabel, element: step.guestElement, binding,
      host: { label: '主运', value: step.hostValue, element: step.hostElement },
      guest: { label: '客运', value: step.guestValue, element: step.guestElement },
      ...progressFields(step.status.code === 'current' ? learning.currentMovementProgress : undefined) };
  });
  const annualMovementId = `year:${year}:annual:movement`;
  const sitianId = `year:${year}:annual:sitian`;
  const zaiquanId = `year:${year}:annual:zaiquan`;
  const annualMovement = { id: annualMovementId, entityIds: [annualMovementId], element: facts.annualElements.suiYun,
    caption: '内环 · ' + learning.annualWheel.annualLabel };
  // The response already supplies third guest = Sitian / sixth guest = Zaiquan.
  // Confirm the supplied identity before linking, rather than deriving a cycle.
  const third = facts.timeline.find(step => step.index === 3 && step.guestQi === facts.summary.sitian);
  const sixth = facts.timeline.find(step => step.index === 6 && step.guestQi === facts.summary.zaiquan);
  const sitian = { id: sitianId, entityIds: [sitianId, ...(third ? [`year:${year}:qi:${third.index}:guest`] : [])], element: facts.annualElements.sitian,
    caption: (third ? third.name + '司天位' : '司天') + ' · ' + facts.summary.sitian };
  const zaiquan = { id: zaiquanId, entityIds: [zaiquanId, ...(sixth ? [`year:${year}:qi:${sixth.index}:guest`] : [])], element: facts.annualElements.zaiquan,
    caption: (sixth ? sixth.name + '在泉位' : '在泉') + ' · ' + facts.summary.zaiquan };
  const currentQi = stageBinding(year, 'qi', facts.currentStep.index, facts.currentStep.guestElement);
  const movement = stageBinding(year, 'movement', currentMovement.index, currentMovement.guestElement);
  const annualRelationId = `year:${year}:relation:annual`;

  return {
    qi, movements,
    resonance: {
      annualMovement, sitian, zaiquan,
      annualRelation: { id: annualRelationId, entityIds: [annualRelationId, ...annualMovement.entityIds, ...sitian.entityIds], element: undefined,
        caption: learning.annualRelation.label + ' · ' + learning.annualRelation.relation },
      currentQi: { ...currentQi, caption: '外环当下 · ' + facts.currentStep.name + ' · ' + learning.currentQi.label },
      currentMovement: { ...movement, caption: '内环当下 · ' + currentMovement.name + ' · ' + currentMovement.relation.label },
    },
  };
}

export function isAtmosphereRelated(active: AtmosphereBinding | undefined, candidate: AtmosphereBinding): boolean {
  return active !== undefined && active.entityIds.some(id => candidate.entityIds.includes(id));
}
