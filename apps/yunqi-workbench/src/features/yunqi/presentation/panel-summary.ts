import type { ScopedLearningRelation } from './map-learning';
import type { ElementKind, SixQiStageViewModel, YunQiYearSummaryViewModel } from './view-model';
import { mapMovementElement, mapQiElement } from './visual-mappings';

export interface PanelSummaryViewModel {
  readonly source?: '当下' | '所选年度' | '指定时点' | '先天对照时的当下';
  readonly year: number;
  readonly ganzhi: string;
  readonly annual: string;
  readonly yearElement: ElementKind;
  readonly yearProgress?: number;
  readonly sitian: string;
  readonly sitianElement: ElementKind;
  readonly zaiquan: string;
  readonly zaiquanElement: ElementKind;
  readonly stage?: string;
  readonly guestQi?: string;
  readonly guestElement?: ElementKind;
  readonly relation?: Pick<ScopedLearningRelation, 'label' | 'badgeLabel' | 'explanation'> & {
    /** The current qi mapper supplies its teaching tone. Alert requires an explicit signal. */
    readonly tone: ScopedLearningRelation['tone'] | 'alert';
  };
}

export function mapPanelSummary(
  summary: YunQiYearSummaryViewModel,
  current?: { readonly step: SixQiStageViewModel; readonly relation: ScopedLearningRelation },
): PanelSummaryViewModel {
  return {
    year: summary.year,
    yearProgress: summary.yearProgress,
    ganzhi: summary.stemBranch.ganzhi,
    annual: `${summary.suiYun.element}运${summary.suiYun.state}`,
    yearElement: mapMovementElement(summary.suiYun.element),
    sitian: summary.sitian,
    sitianElement: mapQiElement(summary.sitian),
    zaiquan: summary.zaiquan,
    zaiquanElement: mapQiElement(summary.zaiquan),
    stage: current?.step.name,
    guestQi: current?.step.guestQi,
    guestElement: current && mapQiElement(current.step.guestQi),
    relation: current && {
      label: current.relation.label, badgeLabel: current.relation.badgeLabel,
      explanation: current.relation.explanation, tone: current.relation.tone,
    },
  };
}
