import type { YunQiCalculationDto } from '@yunqi/contracts';
import { YUNQI_API_CONTRACT_ID } from '@yunqi/contracts';
import { mapMovementElement, mapQiElement } from './visual-mappings';
import { mapStageProgress } from './map-stage-progress';
import {
  labeledCode,
  mapSixQiStageTuple,
  mapRuleExplanations,
  mapYunQiTime,
  mapYunQiYearSummary,
} from './map-yunqi-shared';
import type {
  CurrentSixQiStageTuple,
  CurrentSixQiStageViewModel,
  CurrentYunQiViewModel,
  SixQiStageViewModel,
  YunQiStageStatusCode,
} from './view-model';

const STAGE_STATUS_LABELS = {
  completed: '已结束',
  current: '当前',
  upcoming: '未开始',
} as const satisfies Record<YunQiStageStatusCode, string>;

const STAGE_TICKS = {
  初之气: '初', 二之气: '二', 三之气: '三', 四之气: '四', 五之气: '五', 终之气: '终',
} as const satisfies Record<SixQiStageViewModel['name'], string>;

export function stageStatus(index: number, currentIndex: number) {
  const code = index < currentIndex ? 'completed' : index === currentIndex ? 'current' : 'upcoming';
  return labeledCode<YunQiStageStatusCode>(code, STAGE_STATUS_LABELS);
}

function enhanceCurrentStage(
  stage: SixQiStageViewModel,
  currentStepIndex: number,
): CurrentSixQiStageViewModel {
  return {
    ...stage,
    status: stageStatus(stage.index, currentStepIndex),
    hostElement: mapQiElement(stage.hostQi),
    guestElement: mapQiElement(stage.guestQi),
    tickLabel: STAGE_TICKS[stage.name],
  };
}

function mapCurrentSixQiStageTuple(
  dto: YunQiCalculationDto,
): CurrentSixQiStageTuple {
  const [first, second, third, fourth, fifth, sixth] =
    mapSixQiStageTuple(dto.sixQi.steps);
  const currentStepIndex = dto.currentStep.index;

  return [
    enhanceCurrentStage(first, currentStepIndex),
    enhanceCurrentStage(second, currentStepIndex),
    enhanceCurrentStage(third, currentStepIndex),
    enhanceCurrentStage(fourth, currentStepIndex),
    enhanceCurrentStage(fifth, currentStepIndex),
    enhanceCurrentStage(sixth, currentStepIndex),
  ];
}

export function mapCurrentYunQi(
  dto: YunQiCalculationDto,
): CurrentYunQiViewModel {
  const timeline = mapCurrentSixQiStageTuple(dto);
  const currentStep = timeline.find(
    (step) => step.status.code === 'current',
  );

  if (!currentStep) {
    throw new Error(
      'Current YunQi step is missing from sixQi.steps',
    );
  }

  const currentStepProgress = mapStageProgress(dto.currentStepProgress, {
    startLabel: dto.currentStep.startTerm,
    endLabel: dto.currentStep.endTerm,
    endLocalTime: dto.currentStep.end.localTime,
    transition: '交气',
  });

  return {
    inputTime: mapYunQiTime(dto.input),
    inputDate: dto.input.localTime.slice(0, 10),
    progressLabel: `六步气进度：${timeline.map((step) => `第${step.index}步${step.name}，${step.status.label}${step.status.code === 'current' ? `，${currentStepProgress.elapsedLabel}` : ''}`).join('；')}`,
    currentStepProgress,
    annualElements: {
      suiYun: mapMovementElement(dto.suiYun.element),
      sitian: mapQiElement(dto.sixQi.sitian),
      zaiquan: mapQiElement(dto.sixQi.zaiquan),
    },
    summary: mapYunQiYearSummary(dto, dto.yearElapsedRatio),
    currentStep,
    timeline,
    explanations: mapRuleExplanations(dto.explanations),
    ruleVersion: dto.ruleVersion,
    contractId: YUNQI_API_CONTRACT_ID,
  };
}
