import type {
  YunQiCalendarTime,
  YunQiInstant,
} from './calendar/time.js';
import type { STEP_BOUNDARY_TERMS } from './rules/phase1-rules.js';

export type Element = '木' | '火' | '土' | '金' | '水';
export type YunState = '太过' | '不及';
export type HeavenlyStem =
  | '甲'
  | '乙'
  | '丙'
  | '丁'
  | '戊'
  | '己'
  | '庚'
  | '辛'
  | '壬'
  | '癸';
export type EarthlyBranch =
  | '子'
  | '丑'
  | '寅'
  | '卯'
  | '辰'
  | '巳'
  | '午'
  | '未'
  | '申'
  | '酉'
  | '戌'
  | '亥';
export type Qi =
  | '厥阴风木'
  | '少阴君火'
  | '太阴湿土'
  | '少阳相火'
  | '阳明燥金'
  | '太阳寒水';
export type QiRelation = 'SAME_QI' | 'DIFFERENT_QI';
export type ElementRelation = 'SAME_ELEMENT' | 'DIFFERENT_ELEMENT';
export type HostGuestDirection =
  | 'NONE'
  | 'HOST_GENERATES_GUEST'
  | 'GUEST_GENERATES_HOST'
  | 'HOST_CONTROLS_GUEST'
  | 'GUEST_CONTROLS_HOST';

export interface HostGuestRelationResult {
  readonly qiRelation: QiRelation;
  readonly elementRelation: ElementRelation;
  readonly direction: HostGuestDirection;
  readonly traditionalLabel: string;
}

export interface MovementRelationResult {
  readonly elementRelation: ElementRelation;
  readonly direction: HostGuestDirection;
  readonly traditionalLabel: string;
}

export interface StageProgress {
  readonly elapsedRatio: number;
  readonly remainingCalendarDays: number;
  readonly endsOnInputDate: boolean;
}

export type Tone =
  | '太角'
  | '少角'
  | '太徵'
  | '少徵'
  | '太宫'
  | '少宫'
  | '太商'
  | '少商'
  | '太羽'
  | '少羽';
export type StepName = '初之气' | '二之气' | '三之气' | '四之气' | '五之气' | '终之气';
export type SixQiBoundaryTerm = (typeof STEP_BOUNDARY_TERMS)[number];

export interface StemBranch {
  year: number;
  ganzhi: string;
  stem: HeavenlyStem;
  branch: EarthlyBranch;
}

export interface SuiYun {
  element: Element;
  state: YunState;
  tone: Tone;
}

export interface SitianZaiquan {
  sitian: Qi;
  zaiquan: Qi;
}

export interface SixQiStep {
  index: 1 | 2 | 3 | 4 | 5 | 6;
  name: StepName;
  start: YunQiInstant;
  end: YunQiInstant;
  startTerm: SixQiBoundaryTerm;
  endTerm: SixQiBoundaryTerm;
  hostQi: Qi;
  guestQi: Qi;
  relation: HostGuestRelationResult;
}

export interface YunQiYearResult extends StemBranch {
  start: YunQiInstant;
  end: YunQiInstant;
  suiYun: SuiYun;
  sitian: Qi;
  zaiquan: Qi;
  steps: readonly SixQiStep[];
  ruleVersion: string;
  explanations: readonly string[];
}

export interface YunQiResult extends YunQiYearResult {
  input: YunQiInstant;
  currentStep: SixQiStep;
  readonly yearElapsedRatio: number;
  readonly currentStepProgress: StageProgress;
}

export interface YunQiCalendarResult extends YunQiYearResult {
  readonly input: YunQiCalendarTime;
  readonly currentStep: SixQiStep;
  readonly yearElapsedRatio: number;
  readonly currentStepProgress: StageProgress;
}
