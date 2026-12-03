import type { LearningViewModel } from './map-learning';
import type { ElementKind, StageProgressViewModel, YunQiStageStatusCode, YunQiTimeViewModel } from './view-model';

export type ShichenBranch = '子' | '丑' | '寅' | '卯' | '辰' | '巳' | '午' | '未' | '申' | '酉' | '戌' | '亥';
export interface ShichenViewModel {
  readonly branch: ShichenBranch;
  readonly label: string;
  readonly timeRange: string;
  readonly message: string;
  readonly tint: 'morning' | 'noon' | 'afternoon' | 'night';
}

// Presentation copy only: these entries do not infer physiology or change the
// authoritative service clock. The four previews never construct a fake date.
const SHICHEN: readonly ShichenViewModel[] = [
  { branch: '子', label: '子时', timeRange: '23:00–01:00', message: '夜已深，给自己留一点安静。', tint: 'night' },
  { branch: '丑', label: '丑时', timeRange: '01:00–03:00', message: '夜色深，忙完记得歇一歇。', tint: 'night' },
  { branch: '寅', label: '寅时', timeRange: '03:00–05:00', message: '天将明，片刻舒展也很好。', tint: 'night' },
  { branch: '卯', label: '卯时', timeRange: '05:00–07:00', message: '晨光起，让视线稍作远眺。', tint: 'morning' },
  { branch: '辰', label: '辰时', timeRange: '07:00–09:00', message: '新的一天，按自己的节奏来。', tint: 'morning' },
  { branch: '巳', label: '巳时', timeRange: '09:00–11:00', message: '忙碌之间，记得喝一口水。', tint: 'morning' },
  { branch: '午', label: '午时', timeRange: '11:00–13:00', message: '午间若方便，休息片刻。', tint: 'noon' },
  { branch: '未', label: '未时', timeRange: '13:00–15:00', message: '午后缓一缓，轻轻舒展肩颈。', tint: 'noon' },
  { branch: '申', label: '申时', timeRange: '15:00–17:00', message: '看向远处，让目光歇一歇。', tint: 'afternoon' },
  { branch: '酉', label: '酉时', timeRange: '17:00–19:00', message: '日暮渐近，给忙碌留一点余地。', tint: 'afternoon' },
  { branch: '戌', label: '戌时', timeRange: '19:00–21:00', message: '灯光初上，留片刻给自己。', tint: 'night' },
  { branch: '亥', label: '亥时', timeRange: '21:00–23:00', message: '夜深了，愿片刻安静与你相伴。', tint: 'night' },
];

export const SHICHEN_PREVIEWS = ['巳', '午', '申', '亥'] as const;
export type ShichenPreview = typeof SHICHEN_PREVIEWS[number];

export function shichenForLocalTime(localTime: string): ShichenViewModel | undefined {
  // Read the already-normalized Beijing hour, without a browser clock or zone.
  const hour = localTime.match(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):/);
  return hour ? SHICHEN[Math.floor((Number(hour[1]) + 1) / 2) % SHICHEN.length] : undefined;
}

export function shichenForPreview(branch: ShichenPreview): ShichenViewModel {
  return SHICHEN.find(item => item.branch === branch)!;
}

export interface AtmosphereBinding {
  readonly id: string;
  readonly entityIds: readonly string[];
  readonly element: ElementKind | undefined;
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
  readonly shichen: ShichenViewModel | undefined;
  readonly qi: readonly AtmosphereSegment[];
  readonly movements: readonly AtmosphereSegment[];
  readonly resonance: {
    readonly annualMovement: AtmosphereBinding;
    readonly sitian: AtmosphereBinding;
    readonly zaiquan: AtmosphereBinding;
    readonly annualRelation: AtmosphereBinding;
    readonly currentQi: AtmosphereBinding;
    readonly currentMovement: AtmosphereBinding;
    readonly wheel: AtmosphereBinding;
  };
}

function stageBinding(year: number, kind: 'qi' | 'movement', index: number, element: ElementKind | undefined): AtmosphereBinding {
  const id = `year:${year}:${kind}:${index}`;
  return { id, entityIds: [id, `${id}:host`, `${id}:guest`], element };
}

function progressFields(progress: StageProgressViewModel | undefined) {
  return { elapsedRatio: progress?.elapsedRatio, elapsedLabel: progress?.elapsedLabel, remainingLabel: progress?.remainingLabel };
}

function rangeLabel(start: YunQiTimeViewModel, end: YunQiTimeViewModel): string {
  return `${start.localTime.slice(5, 10)} → ${end.localTime.slice(5, 10)}`;
}

/** Resolve repeated DTO identities and explicit relation endpoints only.
 * Equal five-element colors are never evidence of a business relationship. */
export function mapCurrentAtmosphere(learning: LearningViewModel): CurrentAtmosphereViewModel {
  const { facts, currentMovement } = learning;
  const year = facts.summary.year;
  const qi = facts.timeline.map((step): AtmosphereSegment => {
    const binding = stageBinding(year, 'qi', step.index, step.guestElement);
    return { id: binding.id, kind: 'qi', index: step.index, name: step.name, tickLabel: step.tickLabel,
      status: step.status.code, statusLabel: step.status.label, start: step.start, end: step.end,
      rangeLabel: rangeLabel(step.start, step.end), element: step.guestElement, binding,
      host: { label: '主气', value: step.hostQi, element: step.hostElement },
      guest: { label: '客气', value: step.guestQi, element: step.guestElement },
      ...progressFields(step.status.code === 'current' ? facts.currentStepProgress : undefined) };
  });
  const movements = learning.movements.map((step): AtmosphereSegment => {
    const binding = stageBinding(year, 'movement', step.index, step.guestElement);
    return { id: binding.id, kind: 'movement', index: step.index, name: step.name, tickLabel: step.tickLabel,
      status: step.status.code, statusLabel: step.status.label, start: step.start, end: step.end,
      rangeLabel: rangeLabel(step.start, step.end), element: step.guestElement, binding,
      host: { label: '主运', value: step.hostValue, element: step.hostElement },
      guest: { label: '客运', value: step.guestValue, element: step.guestElement },
      ...progressFields(step.status.code === 'current' ? learning.currentMovementProgress : undefined) };
  });
  const annualMovementId = `year:${year}:annual:movement`;
  const sitianId = `year:${year}:annual:sitian`;
  const zaiquanId = `year:${year}:annual:zaiquan`;
  const annualMovement = { id: annualMovementId, entityIds: [annualMovementId], element: facts.annualElements.suiYun };
  // The response already supplies third guest = Sitian / sixth guest = Zaiquan.
  // Confirm the supplied identity before linking, rather than deriving a cycle.
  const third = facts.timeline.find(step => step.index === 3 && step.guestQi === facts.summary.sitian);
  const sixth = facts.timeline.find(step => step.index === 6 && step.guestQi === facts.summary.zaiquan);
  const sitian = { id: sitianId, entityIds: [sitianId, ...(third ? [`year:${year}:qi:${third.index}:guest`] : [])], element: facts.annualElements.sitian };
  const zaiquan = { id: zaiquanId, entityIds: [zaiquanId, ...(sixth ? [`year:${year}:qi:${sixth.index}:guest`] : [])], element: facts.annualElements.zaiquan };
  const currentQi = stageBinding(year, 'qi', facts.currentStep.index, facts.currentStep.guestElement);
  const movement = stageBinding(year, 'movement', currentMovement.index, currentMovement.guestElement);
  const annualRelationId = `year:${year}:relation:annual`;

  return {
    shichen: shichenForLocalTime(facts.inputTime.localTime), qi, movements,
    resonance: {
      annualMovement, sitian, zaiquan,
      annualRelation: { id: annualRelationId, entityIds: [annualRelationId, ...annualMovement.entityIds, ...sitian.entityIds], element: undefined },
      currentQi,
      currentMovement: movement,
      wheel: { id: `year:${year}:wheel`, entityIds: [...annualMovement.entityIds, ...currentQi.entityIds, ...movement.entityIds], element: facts.annualElements.suiYun },
    },
  };
}

export function isAtmosphereRelated(active: AtmosphereBinding | undefined, candidate: AtmosphereBinding): boolean {
  return active !== undefined && active.entityIds.some(id => candidate.entityIds.includes(id));
}
