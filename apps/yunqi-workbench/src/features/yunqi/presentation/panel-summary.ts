import type { ScopedLearningRelation } from './map-learning';
import type { SixQiStageViewModel, YunQiYearSummaryViewModel } from './view-model';

export interface PanelSummaryViewModel {
  readonly ganzhi: string;
  readonly annual: string;
  readonly sitian: string;
  readonly zaiquan: string;
  readonly stage?: string;
  readonly guestQi?: string;
  readonly relation?: Pick<ScopedLearningRelation, 'label' | 'badgeLabel' | 'explanation' | 'tone'>;
}

export function mapPanelSummary(
  summary: YunQiYearSummaryViewModel,
  current?: { readonly step: SixQiStageViewModel; readonly relation: ScopedLearningRelation },
): PanelSummaryViewModel {
  return {
    ganzhi: summary.stemBranch.ganzhi,
    annual: `${summary.suiYun.element}运${summary.suiYun.state}`,
    sitian: summary.sitian,
    zaiquan: summary.zaiquan,
    stage: current?.step.name,
    guestQi: current?.step.guestQi,
    relation: current && {
      label: current.relation.label, badgeLabel: current.relation.badgeLabel,
      explanation: current.relation.explanation, tone: current.relation.tone,
    },
  };
}
