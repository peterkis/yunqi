import type { ConstitutionAssessmentDto, ConstitutionQuestionnaireDto } from '@yunqi/contracts';
import type { AnnualSnapshotValues, BirthSessionComparison, LearningViewModel, SnapshotElementValue } from '../../yunqi/presentation/map-learning';
import type { ElementKind, YunQiTimeViewModel } from '../../yunqi/presentation/view-model';

export type QuestionnaireSex = 'male' | 'female';

export interface ConstitutionQuestionnaireViewModel {
  readonly id: ConstitutionQuestionnaireDto['id'];
  readonly version: string;
  readonly title: string;
  readonly standard: string;
  readonly sourceUrl: string;
  readonly sourceNote: string;
  readonly instructions: readonly string[];
  readonly questions: readonly { readonly id: string; readonly text: string; readonly sex: 'all' | QuestionnaireSex }[];
  readonly scales: readonly { readonly id: string; readonly name: string; readonly shortName: string; readonly questionIds: readonly string[] }[];
  readonly options: readonly { readonly value: 1 | 2 | 3 | 4 | 5; readonly label: string; readonly description: string }[];
}

export interface ConstitutionProgressViewModel {
  readonly completed: number;
  readonly total: number;
  readonly label: string;
  readonly dimensions: readonly {
    readonly id: string;
    readonly shortName: string;
    readonly answered: boolean;
    readonly current: boolean;
    readonly count: string;
    readonly label: string;
    readonly fillWidth: string;
  }[];
}

export interface ConstitutionContextViewModel {
  readonly current: ConstitutionContextFactsViewModel & {
    readonly time: YunQiTimeViewModel;
    readonly ruleVersion: string;
    readonly learningRuleVersion: string;
    readonly contractId: string;
  };
  readonly birth?: {
    readonly ambiguous: boolean;
    readonly dahanSplit: boolean;
    readonly precision: 'date' | 'time' | 'year';
    readonly candidates: readonly (ConstitutionContextFactsViewModel & { readonly label: string; readonly from: YunQiTimeViewModel; readonly until: YunQiTimeViewModel })[];
  };
}

interface ConstitutionContextFactsViewModel {
  readonly periodLabel: string;
  readonly elementLabel: string;
  readonly element: ElementKind | undefined;
  readonly yearSummary: string;
  readonly yearElement: ElementKind | undefined;
  readonly guestQiSummary: string;
  readonly annual: AnnualSnapshotValues;
  readonly stages: readonly { readonly name: string; readonly host: SnapshotElementValue; readonly guest: SnapshotElementValue }[];
}

function contextFacts(learning: LearningViewModel) {
  const { summary, currentStep, annualElements } = learning.facts;
  const movement = learning.currentMovement;
  const suiYun = { label: `${summary.suiYun.element}运${summary.suiYun.state}`, element: annualElements.suiYun };
  return {
    periodLabel: `${summary.stemBranch.ganzhi} · ${currentStep.name}`,
    elementLabel: `客气${currentStep.guestQi}`,
    element: currentStep.guestElement,
    yearSummary: `${summary.stemBranch.ganzhi} · ${suiYun.label}`,
    yearElement: suiYun.element,
    guestQiSummary: `${currentStep.name} · 客气${currentStep.guestQi}`,
    annual: { suiYun, sitian: { label: summary.sitian, element: annualElements.sitian }, zaiquan: { label: summary.zaiquan, element: annualElements.zaiquan } },
    stages: [
      { name: currentStep.name, host: { label: currentStep.hostQi, element: currentStep.hostElement }, guest: { label: currentStep.guestQi, element: currentStep.guestElement } },
      { name: movement.name, host: { label: movement.hostLabel, element: movement.hostElement }, guest: { label: movement.guestLabel, element: movement.guestElement } },
    ],
  };
}

/** Only projects already loaded ViewModels; never fetches or infers a candidate. */
export function mapConstitutionContext(current: LearningViewModel, comparison?: BirthSessionComparison): ConstitutionContextViewModel {
  return {
    current: { ...contextFacts(current), time: current.facts.inputTime,
      ruleVersion: current.facts.ruleVersion, learningRuleVersion: current.ruleVersion, contractId: current.facts.contractId },
    ...(comparison ? { birth: {
      ambiguous: comparison.ambiguous,
      dahanSplit: comparison.ambiguous && comparison.candidates.length === 2 && (
        comparison.birthPrecision === 'year' ||
        comparison.candidates[0].learning.facts.summary.year !== comparison.candidates[1].learning.facts.summary.year
      ),
      precision: comparison.birthPrecision,
      candidates: comparison.birthPrecision === 'year' ? comparison.candidates.map(item => ({
        label: item.label, from: item.from, until: item.until, annual: item.annual, stages: [],
        periodLabel: item.birthGanzhi, elementLabel: item.annual.suiYun.label, element: item.annual.suiYun.element,
        yearSummary: `${item.birthGanzhi} · ${item.annual.suiYun.label}`, yearElement: item.annual.suiYun.element, guestQiSummary: '',
      })) : comparison.candidates.map((candidate) => ({
        label: candidate.label, ...contextFacts(candidate.learning), from: candidate.from, until: candidate.until,
      })),
    } } : {}),
  };
}

export interface ConstitutionAssessmentViewModel {
  readonly questionnaireId: string;
  readonly version: string;
  readonly sexLabel: string;
  readonly summary: string;
  readonly decision: string;
  /** Plain-text assessment record; contains every returned match and tendency. */
  readonly recordText: string;
  readonly referenceSummary: string;
  readonly referenceLeaders: readonly string[];
  readonly referenceTendency: string;
  readonly referenceLabel: string;
  readonly matchedTypes: readonly { readonly id: string; readonly name: string; readonly shortName: string; readonly score: number }[];
  readonly tendencyTypes: readonly { readonly id: string; readonly name: string; readonly shortName: string }[];
  readonly results: readonly {
    readonly id: string;
    readonly name: string;
    readonly shortName: string;
    readonly label: string;
    readonly status: 'yes' | 'tendency' | 'basically' | 'no';
    readonly score: number;
    readonly displayScore: string;
    readonly rawScore: number;
    readonly itemCount: number;
    readonly tone: 'primary' | 'secondary' | 'neutral';
    readonly fillWidth: string;
    readonly chartLabel: string;
  }[];
}

const OPTION_DESCRIPTIONS: Readonly<Record<number, string>> = { 1: '根本不', 2: '有一点', 3: '有些', 4: '相当', 5: '非常' };

export function mapQuestionnaire(value: ConstitutionQuestionnaireDto): ConstitutionQuestionnaireViewModel {
  return { id: value.id, version: value.version, title: value.title, standard: value.standard,
    sourceUrl: value.sourceUrl, sourceNote: value.sourceNote, instructions: [...value.instructions],
    questions: value.questions.map((question) => ({ id: question.id, text: question.text, sex: question.sex })),
    // The API preserves the standard appendix order. Item direction is not
    // needed here: progress counts answers, independently of scoring.
    scales: value.scales.map((scale) => ({ id: scale.id, name: scale.name, shortName: scale.name.replace(/质$/, ''),
      questionIds: scale.items.map((item) => item.questionId) })),
    options: value.options.map((option) => ({
      value: option.value as 1 | 2 | 3 | 4 | 5,
      label: option.label.split('（')[0],
      description: OPTION_DESCRIPTIONS[option.value],
    })) };
}

/** Counts the DTO's memberships after sex filtering, including shared items. */
export function mapQuestionnaireProgress(questionnaire: ConstitutionQuestionnaireViewModel, sex: QuestionnaireSex,
  answers: Readonly<Record<string, number>>, currentQuestionId?: string): ConstitutionProgressViewModel {
  const questions = questionnaire.questions.filter((question) => question.sex === 'all' || question.sex === sex);
  const applicable = new Set(questions.map((question) => question.id));
  const completed = questions.filter((question) => answers[question.id] !== undefined).length;
  const position = questions.findIndex((question) => question.id === currentQuestionId);
  return {
    completed, total: questions.length,
    label: `已答 ${completed} / ${questions.length} 题${position >= 0 ? `，当前第 ${position + 1} 题` : '，全部作答完成'}`,
    dimensions: questionnaire.scales.map((scale) => {
      const ids = scale.questionIds.filter((id) => applicable.has(id));
      const count = ids.filter((id) => answers[id] !== undefined).length;
      const current = currentQuestionId !== undefined && ids.includes(currentQuestionId);
      const complete = ids.length > 0 && count === ids.length;
      return { id: scale.id, shortName: scale.shortName, answered: count > 0, current,
        count: complete ? '✓' : `${count}/${ids.length}`,
        label: `${scale.name}：${count}/${ids.length}${complete ? '，全部答完' : ''}${current ? '，当前题所属维度' : ''}`,
        fillWidth: `${ids.length > 0 ? count / ids.length * 100 : 0}%` };
    }),
  };
}

export function mapAssessment(value: ConstitutionAssessmentDto): ConstitutionAssessmentViewModel {
  // Rank the returned scores for display; membership and decisions come from the API.
  const namedType = (id: string) => {
    const name = value.results.find((result) => result.id === id)!.name;
    return { id, name, shortName: name.replace(/质$/, '') };
  };
  type Score = ConstitutionAssessmentDto['results'][number];
  const compare = (a: Score, b: Score) => b.score - a.score ||
    Number(b.status === 'yes' && b.id !== 'balanced') - Number(a.status === 'yes' && a.id !== 'balanced');
  const ranked = typeof value.results.toSorted === 'function'
    ? value.results.toSorted(compare) : [...value.results].sort(compare);
  const matchedTypes = ranked.filter(result => value.matchedTypes.includes(result.id))
    .map(({ id, name, score }) => ({ id, name, shortName: name.replace(/质$/, ''), score }));
  const tendencyTypes = value.tendencyTypes.map(namedType);
  const balanced = value.results.find((result) => result.id === 'balanced');
  const decision = balanced?.status === 'yes' ? balanced.name
    : balanced?.status === 'basically' ? `基本是${balanced.name}`
    : matchedTypes.length === 1 ? matchedTypes[0].name
    : matchedTypes.length > 1 ? '偏颇质兼夹' : '未达明确类型';
  const mixed = matchedTypes.length >= 2;
  const referenceSummary = mixed ? `${decision} · ${matchedTypes.length} 项` : matchedTypes[0]?.shortName ?? decision;
  const referenceLeaders = mixed ? matchedTypes.filter(type => type.score === matchedTypes[0].score).map(type => type.shortName) : [];
  const referenceTendency = tendencyTypes.length ? `倾向 · ${tendencyTypes.length > 2 ? `${tendencyTypes.length} 项` : tendencyTypes.map(type => type.shortName).join('、')}` : '';
  const referenceLabel = [
    matchedTypes.length ? `是：${matchedTypes.map((type) => type.name).join('、')}` : decision,
    tendencyTypes.length ? `倾向：${tendencyTypes.map((type) => type.name).join('、')}` : '',
  ].filter(Boolean).join('；');
  // Preserve the API's classifications, including basically balanced. A higher
  // score only orders names; it does not establish a primary constitution.
  const recordDecision = mixed ? `${matchedTypes.map(type => type.name).join('、')}（兼夹）`
    : balanced?.status === 'yes' || balanced?.status === 'basically' || matchedTypes.length ? decision
    : '未达明确体质类型判定条件';
  const recordStandard = value.questionnaireId === 'GBT46939-2025' ? 'GB/T 46939-2025' : value.questionnaireId;
  const recordText = `中医体质测评（${recordStandard}）提示：${recordDecision}${
    tendencyTypes.length ? `；有${tendencyTypes.map(type => type.name).join('、')}倾向` : ''}。`;
  return { questionnaireId: value.questionnaireId, version: value.version, summary: value.summary,
    sexLabel: value.sex === 'male' ? '男性版' : '女性版',
    decision, recordText, referenceSummary, referenceLeaders, referenceTendency, referenceLabel, matchedTypes, tendencyTypes,
    results: ranked.map((result) => ({
      id: result.id, name: result.name, shortName: result.name.replace(/质$/, ''), label: result.label, status: result.status, score: result.score,
      displayScore: result.score.toFixed(1), rawScore: result.rawScore, itemCount: result.itemCount,
      tone: result.status === 'yes' ? 'primary' : result.status === 'tendency' ? 'secondary' : 'neutral',
      fillWidth: `${result.score}%`,
      chartLabel: `${result.name}，转化分 ${result.score.toFixed(1)} 分（满分100），判定${result.label}；${result.id === 'balanced' ? '本项参考刻度60，还需结合其余八项' : '参考刻度30与40'}；原始分${result.rawScore}，${result.itemCount}个条目。`,
    })) };
}
