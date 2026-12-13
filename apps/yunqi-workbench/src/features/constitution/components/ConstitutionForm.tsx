import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { Button } from '../../../components/design/Button';
import { InlineText } from '../../../components/design/InlineText';
import { MoreRowSummary } from '../../../components/design/MoreRow';
import { SourceCitation } from '../../../components/design/SourceCitation';
import { PanelView } from '../../../components/layout/PanelView';
import { useSessionVisible } from '../../../components/layout/SessionVisibility';
import { slideFade } from '../../../app/navigation-transition';
import { animateMotion } from '../../../lib/motion';
import { skipActiveOutgoingViewTransition } from '../../../lib/outgoing-view-transition';
import { useMotionInFlightObserver, useMotionLevel } from '../../../providers/MotionProvider';
import type { ConstitutionAssessmentViewModel, ConstitutionContextViewModel, ConstitutionQuestionnaireViewModel, QuestionnaireSex } from '../presentation/map-constitution';
import { mapQuestionnaireProgress } from '../presentation/map-constitution';
import { useConstitutionAssessment } from '../hooks/useConstitution';
import { ConstitutionAnswerList } from './ConstitutionAnswerList';
import { ConstitutionChoices } from './ConstitutionChoices';
import { ConstitutionResults } from './ConstitutionResults';
import { ConstitutionSexCards } from './ConstitutionSexCards';
import { ConstitutionActionBar } from './ConstitutionActionBar';
import { ConstitutionContext, ConstitutionContextDetails } from './ConstitutionContext';
import { ConstitutionDimension } from './ConstitutionDimension';
import { FloatingConfirmHud } from './FloatingConfirmHud';
import { useConstitutionReviewMotion } from './useConstitutionReviewMotion';

export const ANSWER_HOLD_MS = 140;

// The browser still sizes these prompts at the live width and font. Only
// their React subtree is reused while moving through the same edition.
const PromptSizes = memo(function PromptSizes({ questions }: Pick<ConstitutionQuestionnaireViewModel, 'questions'>) {
  return questions.map(item => <span key={item.id} aria-hidden="true" data-prompt={item.text} />);
});

function frameAnswerPrompt(heading: HTMLHeadingElement, preservePosition: boolean) {
  if (heading.ownerDocument.activeElement !== heading) return;
  const screen = heading.closest<HTMLElement>('.constitution-question-screen');
  const viewport = heading.closest<HTMLElement>('.panel-shell__content');
  const slot = heading.parentElement;
  if (!screen || !viewport || !slot) return;
  const bounds = viewport.getBoundingClientRect();
  const prompt = slot.getBoundingClientRect();
  const coveredTop = Number.parseFloat(getComputedStyle(viewport).scrollPaddingBlockStart) || 0;
  if (preservePosition && prompt.top >= bounds.top + coveredTop && prompt.bottom <= bounds.bottom) return;
  // Frame the complete task when it fits. At large text sizes, reveal the
  // prompt first and let the clinician scroll to the choices.
  const target = screen.offsetHeight <= viewport.clientHeight - coveredTop ? screen : slot;
  target.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}

export interface ConstitutionSessionProgress {
  readonly completed: number;
  readonly total: number;
  readonly hasResult: boolean;
  readonly reviewing?: boolean;
}

export interface ConstitutionFormProps {
  readonly onProgressChange?: (progress: ConstitutionSessionProgress) => void;
  readonly questionnaire: ConstitutionQuestionnaireViewModel;
  readonly context?: ConstitutionContextViewModel;
  readonly currentFallback?: ReactNode;
  readonly onSessionChange?: (active: boolean) => void;
  readonly actionsEnabled?: boolean;
}

export function ConstitutionForm({ questionnaire, context, currentFallback, onSessionChange, onProgressChange, actionsEnabled = true }: ConstitutionFormProps) {
  const mutation = useConstitutionAssessment();
  const visible = useSessionVisible();
  const level = useMotionLevel();
  const observeInFlight = useMotionInFlightObserver();
  const [sex, setSex] = useState<QuestionnaireSex | ''>('');
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [questionIndex, setQuestionIndex] = useState(0);
  const [assessment, setAssessment] = useState<ConstitutionAssessmentViewModel>();
  const [review, setReview] = useState<'list' | 'edit'>();
  const [correction, setCorrection] = useState<number>();
  const [revealResult, setRevealResult] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmingSexChange, setConfirmingSexChange] = useState(false);
  const [dimensionsFit, setDimensionsFit] = useState(false);
  const [dimensionsOverride, setDimensionsOverride] = useState<boolean>();
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [confirmingAnswer, setConfirmingAnswer] = useState(false);
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');
  const formRef = useRef<HTMLFormElement>(null);
  const dimensionsPanelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const questionNumberRef = useRef<HTMLSpanElement>(null);
  const previousPrompt = useRef<string | undefined>(undefined);
  const sexRef = useRef<HTMLFieldSetElement>(null);
  const changeSexRef = useRef<HTMLButtonElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const transitionReview = useConstitutionReviewMotion(formRef, reviewButton, actionsEnabled);
  const correctionActions = useRef<HTMLDivElement>(null);
  const reviewFocus = useRef<'entry' | 'decision' | undefined>(undefined);
  const focusSex = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // A delayed advance must not pull focus back if the user has moved elsewhere
  // (e.g. drilled into 原文 and returned) during ANSWER_HOLD_MS.
  const keepFocus = useRef(false);
  const pendingAdvanceFocus = useRef(false);
  const preserveAnswerPosition = useRef(false);
  const submitting = useRef(false);
  const revision = useRef(0);
  const questionId = useId();
  const helpId = useId();
  const confirmationId = useId();
  const dimensionsId = useId();
  const formId = useId();
  const confirming = confirmingSexChange || confirmingEnd;
  const questions = useMemo(() => sex === '' ? [] : questionnaire.questions.filter(
    question => question.sex === 'all' || question.sex === sex), [questionnaire.questions, sex]);
  const question = questions[questionIndex];
  const progress = useMemo(() => sex !== '' ? mapQuestionnaireProgress(questionnaire, sex, answers, question?.id) : undefined,
    [questionnaire, sex, answers, question?.id]);
  const completed = progress?.completed ?? 0;
  const total = questions.length;
  const hasResult = assessment !== undefined;
  const showResult = hasResult && !review;
  const editing = review === 'edit';
  const firstQuestion = questionIndex === 0 && !editing;
  const editionEntry = firstQuestion && direction === 'forward';
  const promptId = question?.id;
  const selectedValue = question && (editing ? correction : answers[question.id]);
  const hasSession = sex !== '';
  const complete = hasSession && !question && !assessment;
  const completionPercent = total > 0 ? completed / total * 100 : 0;
  const dimensionsOpen = dimensionsOverride ?? dimensionsFit;
  const measureDimensions = visible && !review && !assessment && question !== undefined && dimensionsOverride === undefined;

  useLayoutEffect(() => {
    if (!measureDimensions) return;
    const form = formRef.current;
    const panel = dimensionsPanelRef.current;
    const grid = panel?.firstElementChild;
    const questionScreen = headingRef.current?.closest('.constitution-question-screen');
    const viewport = form?.closest<HTMLElement>('.panel-shell__content');
    if (!form || !panel || !grid || !questionScreen || !viewport) return;

    const measure = () => {
      const style = getComputedStyle(viewport);
      const pixels = (value: string) => Number.parseFloat(value) || 0;
      const top = Math.max(pixels(style.paddingBlockStart), pixels(style.scrollPaddingBlockStart));
      const bottom = Math.max(pixels(style.paddingBlockEnd), pixels(style.scrollPaddingBlockEnd));
      const available = viewport.clientHeight - top - bottom;
      const currentHeight = questionScreen.getBoundingClientRect().bottom - form.getBoundingClientRect().top;
      // Replace the current disclosure height with its fully expanded height.
      const expandedHeight = currentHeight - panel.getBoundingClientRect().height + grid.getBoundingClientRect().height;
      setDimensionsFit(available > 0 && expandedHeight <= available);
    };

    measure();
    if (typeof ResizeObserver !== 'function') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    const contextRows = form.querySelector('.constitution-context-rows');
    for (const element of [viewport, questionScreen, grid, panel.previousElementSibling, contextRows]) {
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [measureDimensions, sex]);

  useEffect(() => {
    onProgressChange?.({ completed, total, hasResult, reviewing: Boolean(review) });
  }, [onProgressChange, completed, total, hasResult, review]);

  function cancelAdvance() {
    clearTimeout(timer.current);
    timer.current = undefined;
    pendingAdvanceFocus.current = false;
    setConfirmingAnswer(false);
  }

  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    const advancingAnswer = pendingAdvanceFocus.current;
    pendingAdvanceFocus.current = false;
    if (!visible) return;
    if (keepFocus.current) keepFocus.current = false;
    else if (sex !== '' && (!assessment || editing)) {
      const heading = headingRef.current;
      const preservePosition = preserveAnswerPosition.current;
      const focused = document.activeElement;
      // A user can move focus after the answer timer samples it, before this commit.
      const focusMovedOutside = advancingAnswer && focused !== null && focused !== document.body
        && !formRef.current?.contains(focused);
      if (heading && !focusMovedOutside) {
        heading.focus({ preventScroll: true });
        // PanelView publishes the result header/footer in this layout commit.
        // Measure after the shell has applied those slots, before next input.
        queueMicrotask(() => frameAnswerPrompt(heading, preservePosition));
      }
    }
    else if (sex === '' && focusSex.current) {
      sexRef.current?.querySelector('button')?.focus();
      focusSex.current = false;
    }
    preserveAnswerPosition.current = false;
  }, [sex, questionIndex, hasResult, editing]);
  useLayoutEffect(() => {
    const prior = previousPrompt.current;
    previousPrompt.current = promptId;
    // Choosing an edition already slides the first question into place.
    if (!visible || !firstQuestion || !promptId || prior === promptId || editionEntry || level === 'off') return;
    const full = level === 'full';
    const frames = full ? [
      { opacity: 0, transform: 'translateY(var(--constitution-answer-title-offset))' },
      { opacity: 1, transform: 'translateY(0)' },
    ] : [{ opacity: 0 }, { opacity: 1 }];
    const duration = full ? '--constitution-answer-title-motion' : '--motion-fast';
    const easing = full ? '--constitution-answer-ease' : '--ease-linear';
    const numberMotion = animateMotion(questionNumberRef.current, level, frames, duration, easing);
    const titleMotion = animateMotion(headingRef.current, level, frames, duration, easing);
    return () => { numberMotion?.cancel(); titleMotion?.cancel(); };
  }, [promptId, firstQuestion, editionEntry, level, visible]);
  useLayoutEffect(() => {
    if (!showResult) return;
    const intent = reviewFocus.current;
    reviewFocus.current = undefined;
    if (!visible || !intent) return;
    // The shell installs the footer action after the child layout commit.
    queueMicrotask(() => {
      const form = formRef.current;
      if (!form?.isConnected || form.closest('[hidden], [inert]')) return;
      const target = intent === 'entry' ? reviewButton.current : form.querySelector<HTMLElement>('.constitution-result-title');
      target?.focus({ preventScroll: intent === 'entry' });
    });
  }, [showResult, visible]);
  const dismissSexChange = useCallback(() => setConfirmingSexChange(false), []);
  useEffect(() => { if (!visible) dismissSexChange(); }, [visible, dismissSexChange]);
  // Without both features, the confirmation stays inside the progress card.
  const nativeSexPopover = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function'
    && globalThis.CSS?.supports?.('top: anchor(bottom)') === true;

  function cancelSexChange() {
    dismissSexChange();
    changeSexRef.current?.focus({ preventScroll: true });
  }

  function resetScoring() {
    revision.current += 1;
    submitting.current = false;
    mutation.reset();
    setAssessment(undefined);
    setReview(undefined);
    setError(null);
  }

  function changeSex(next: QuestionnaireSex) {
    slideFade(() => {
      const form = formRef.current;
      if (!form?.isConnected || form.closest('[hidden], [inert]')) return;
      cancelAdvance();
      resetScoring();
      onSessionChange?.(true);
      setDimensionsOverride(undefined);
      setDimensionsFit(false);
      setSex(next);
      setAnswers({});
      setQuestionIndex(0);
      setDirection('forward');
    }, level, 'forward', { onStart: observeInFlight });
  }

  function clearSex() {
    cancelAdvance();
    resetScoring();
    setConfirmingSexChange(false);
    setConfirmingEnd(false);
    focusSex.current = true;
    setSex('');
    setAnswers({});
    setQuestionIndex(0);
  }

  function requestSexChange(event: MouseEvent<HTMLButtonElement>) {
    // The native invoker is inside the light-dismiss boundary. Session state
    // drives show/hide so a tab change can close the same confirmation.
    event.preventDefault();
    cancelAdvance();
    setConfirmingEnd(false);
    if (completed === 0) clearSex();
    else setConfirmingSexChange(open => !open);
  }

  function end() {
    clearSex();
    onSessionChange?.(false);
  }

  function requestEnd() {
    cancelAdvance();
    setConfirmingSexChange(false);
    setConfirmingEnd(true);
  }

  function cancelEnd() {
    setConfirmingEnd(false);
  }

  function previous() {
    cancelEnd();
    cancelAdvance();
    resetScoring();
    preserveAnswerPosition.current = Boolean(question);
    setDirection('backward');
    setQuestionIndex((index) => Math.max(0, index - 1));
  }

  function openReview() {
    transitionReview(true, () => {
      cancelEnd();
      setRevealResult(false);
      setReview('list');
    });
  }

  function editAnswer(index: number) {
    setQuestionIndex(index);
    setCorrection(answers[questions[index].id]);
    setReview('edit');
  }

  function leaveReviewEditor(returnToList = false) {
    revision.current += 1;
    submitting.current = false;
    mutation.reset();
    reviewFocus.current = returnToList ? undefined : 'entry';
    setReview(returnToList ? 'list' : undefined);
    if (!returnToList) setQuestionIndex(questions.length);
    setCorrection(undefined);
  }

  function closeReview() {
    transitionReview(false, leaveReviewEditor);
  }

  function saveCorrection() {
    if (!question || correction === undefined || submitting.current) return;
    if (answers[question.id] === correction) leaveReviewEditor();
    else score({ ...answers, [question.id]: correction });
  }

  function answer(value: number) {
    if (!question || mutation.isPending || timer.current !== undefined) return;
    dismissSexChange();
    cancelEnd();
    if (editing) {
      setCorrection(value);
      return;
    }
    // The first choice can arrive while the edition slide is still moving the whole pane.
    if (editionEntry && visible && document.documentElement.dataset.viewTransition === 'slide-fade') {
      skipActiveOutgoingViewTransition();
    }
    resetScoring();
    const nextAnswers = { ...answers, [question.id]: value };
    setAnswers(nextAnswers);
    setConfirmingAnswer(true);
    const form = headingRef.current?.closest('form');
    const next = () => {
      timer.current = undefined;
      pendingAdvanceFocus.current = true;
      setConfirmingAnswer(false);
      const focused = document.activeElement;
      keepFocus.current = focused !== null && focused !== document.body && !form?.contains(focused);
      preserveAnswerPosition.current = true;
      setDirection('forward');
      setQuestionIndex(questionIndex + 1);
      if (questionIndex + 1 === questions.length) score(nextAnswers);
    };
    timer.current = setTimeout(next, ANSWER_HOLD_MS);
  }

  function questionKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || confirmingSexChange || mutation.isPending
      || (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'))) return;
    if (event.key === 'ArrowLeft' || event.key === 'Backspace') {
      event.preventDefault();
      if (editing) leaveReviewEditor();
      else if (questionIndex > 0) previous();
      return;
    }
    if (!/^[1-5]$/.test(event.key)) return;
    event.preventDefault();
    answer(Number(event.key));
  }

  function score(submittedAnswers: Readonly<Record<string, number>>) {
    if (mutation.isPending || submitting.current || (hasResult && !editing)) return;
    if (sex === '') {
      setError('请先选择量表所用性别。');
      sexRef.current?.focus();
      return;
    }
    const missing = questions.findIndex((item) => submittedAnswers[item.id] === undefined);
    if (missing !== -1) {
      cancelAdvance();
      setQuestionIndex(missing);
      setError(`还有 ${questions.length - completed} 题未作答，请补全后查看结果。`);
      headingRef.current?.focus();
      return;
    }
    cancelAdvance();
    setError(null);
    submitting.current = true;
    const submittedRevision = revision.current;
    mutation.submit({ questionnaireId: questionnaire.id, sex, answers: submittedAnswers }, {
      onSuccess: result => {
        if (revision.current !== submittedRevision) return;
        if (editing) {
          const active = document.activeElement;
          if (active === document.body || formRef.current?.contains(active) || correctionActions.current?.contains(active)) {
            reviewFocus.current = 'decision';
          }
        }
        setAssessment(result);
        setAnswers({ ...submittedAnswers });
        setQuestionIndex(questions.length);
        setReview(undefined);
        setCorrection(undefined);
        setRevealResult(!editing);
      },
      onSettled: () => { if (revision.current === submittedRevision) submitting.current = false; },
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A native submit may validate an incomplete form or retry a failed request.
    // The final answer owns the only automatic submission after its hold.
    if (review || timer.current !== undefined) return;
    if (!confirming && (!hasSession || completed < questions.length || mutation.isError)) score(answers);
  }

  const reserveContext = !context && currentFallback !== undefined;
  const disclosureRows = useMemo(() => !hasResult && <div className="constitution-notes" data-reserve-context={reserveContext || undefined}>
    <details className="constitution-disclosure constitution-source">
      <MoreRowSummary>量表来源与适用说明</MoreRowSummary>
      <p className="constitution-meta num"><InlineText>{`${questionnaire.title} · ${questionnaire.version}`}</InlineText></p>
      <p>{questionnaire.sourceNote}</p>
      <SourceCitation title={`${questionnaire.standard} · ${questionnaire.title}`}>{questionnaire.standard}</SourceCitation>
    </details>
    <ConstitutionContextDetails context={context} />
  </div>, [hasResult, reserveContext, questionnaire, context]);
  const answering = Boolean(question && (!hasResult || editing));
  const actions = hasSession ? <ConstitutionActionBar confirming={confirmingEnd}
    onRequest={requestEnd} onCancel={cancelEnd} onDestroy={end}>
    {answering && !editing && <Button variant="text" disabled={questionIndex === 0} onClick={previous}>
      <ArrowLeft aria-hidden="true" />上一题
    </Button>}
    {showResult && <Button ref={reviewButton} variant="text" onClick={openReview}>核对作答</Button>}
    {complete && mutation.isError && <Button type="submit" form={formId}>重新计分</Button>}
  </ConstitutionActionBar> : undefined;

  return (
    <div className="constitution-session" data-entry={!hasSession || undefined} onKeyDown={(event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (review) {
        event.preventDefault();
        if (editing) leaveReviewEditor();
        else closeReview();
      }
    }}>
      <PanelView enabled={actionsEnabled}
        title={showResult ? '体质测评结果' : undefined}
        drilldown={review ? { title: editing ? '修改作答' : '核对作答', onBack: editing ? () => leaveReviewEditor(true) : closeReview } : undefined}
        actions={editing ? <div ref={correctionActions} className="constitution-correction-actions">
          <Button variant="text" onClick={() => leaveReviewEditor()}>取消修改</Button>
          <Button disabled={mutation.isPending} onClick={saveCorrection}>保存并重新计分</Button>
        </div> : answering || review ? undefined : actions} />
      <form ref={formRef} id={formId} className="constitution-answer-form" onSubmit={submit} aria-label="中医体质量表" aria-busy={mutation.isPending}>
        {!review && <ConstitutionContext context={context} currentFallback={currentFallback}>
          {progress && !assessment ? <section className="constitution-dimensions">
            <div className="constitution-progress-header" onKeyDown={event => {
              if (event.key !== 'Escape' || nativeSexPopover || !confirmingSexChange) return;
              event.preventDefault();
              cancelSexChange();
            }}>
              <div className="constitution-sex-summary">
                <button type="button" className="constitution-dimension-toggle" aria-label="体质维度作答进度"
                  aria-expanded={dimensionsOpen} aria-controls={dimensionsId} onClick={() => setDimensionsOverride(!dimensionsOpen)}>
                  体质维度<ChevronDown aria-hidden="true" />
                </button>
                <span className="constitution-position num" role="img" aria-label={progress.label} aria-live="polite">已答 <b>{progress.completed}</b> / {progress.total}</span>
                <span className="constitution-edition-badge" data-edition={sex}>{sex === 'male' ? '男性版' : '女性版'}</span>
              </div>
              <Button ref={changeSexRef} variant="text" disabled={mutation.isPending} onClick={requestSexChange}
                popoverTarget={completed > 0 && nativeSexPopover ? confirmationId : undefined}
                aria-haspopup={completed > 0 ? 'dialog' : undefined}
                aria-expanded={completed ? confirmingSexChange : undefined} aria-controls={completed ? confirmationId : undefined}>更换</Button>
              {completed > 0 && <FloatingConfirmHud id={confirmationId} trigger={changeSexRef} nativePopover={nativeSexPopover}
                open={confirmingSexChange && visible} message={`更换将清空已作答的 ${completed} 题`}
                onDismiss={dismissSexChange} onCancel={cancelSexChange} onConfirm={clearSex} />}
            </div>
            <div ref={dimensionsPanelRef} id={dimensionsId} className="constitution-dimensions-panel" data-disclosure-panel=""
              data-automatic-disclosure={dimensionsOverride === undefined || undefined}
              hidden={!dimensionsOpen} inert={!dimensionsOpen} aria-hidden={!dimensionsOpen || undefined}>
              <div className="constitution-progress-grid" role="list" aria-label="九种体质作答进度">
                {progress.dimensions.map((dimension) => <ConstitutionDimension key={dimension.id} dimension={dimension} />)}
              </div>
            </div>
          </section> : null}
        </ConstitutionContext>}
        {sex === '' ? <fieldset className="constitution-sex" disabled={mutation.isPending} ref={sexRef} tabIndex={-1}>
          <legend>选择量表所用性别以开始作答</legend>
          <p id={helpId} className="constitution-meta"><InlineText>一题一屏 · 无默认答案 · 切换将清空作答</InlineText></p>
          <ConstitutionSexCards describedBy={helpId} disabled={mutation.isPending}
            questions={questionnaire.questions} onChange={changeSex} />
        </fieldset> : null}
        {hasSession && <div>
          {review === 'list' ? (
            <ConstitutionAnswerList questions={questions} options={questionnaire.options} answers={answers}
              focusIndex={questionIndex < total ? questionIndex : 0} onEdit={editAnswer} />
          ) : showResult && assessment ? (
            <ConstitutionResults assessment={assessment} context={context} reveal={revealResult}>
              {context && <ConstitutionContextDetails context={context} />}
            </ConstitutionResults>
          ) : question ? (
            <div className="constitution-question-screen" data-edition-entry={editionEntry || undefined} data-direction={direction} onKeyDownCapture={(event) => { if (event.key === 'ArrowLeft' || event.key === 'Backspace') questionKey(event); }} onKeyDown={questionKey}>
              <div className="constitution-question-header">
                <div className="constitution-question-meta">
                  <span ref={questionNumberRef} className="constitution-question-number num">第 {questionIndex + 1} / {total} 题</span>
                  {!editing && !dimensionsOpen && progress && <>
                    <span className="constitution-progress-ribbon" style={{ '--constitution-ribbon-completion': `${completionPercent}%` } as CSSProperties}>
                      <progress aria-label="量表作答进度" value={progress.completed} max={progress.total}
                        aria-valuetext={`已答 ${progress.completed} / ${progress.total} 题`} />
                    </span>
                    <span className="num" aria-hidden="true">{Math.round(completionPercent)}%</span>
                  </>}
                </div>
                <div className="constitution-prompt-slot">
                  <PromptSizes questions={questions} />
                  <h3 key={'active-' + question.id} id={questionId} className="constitution-question-title" data-resume-question="" tabIndex={-1} ref={headingRef}>{question.text}</h3>
                </div>
                <p id={helpId} className="constitution-meta num">
                  <span>请患者根据近一年的体验和感觉作答</span>{' '}
                  <span className="constitution-question-shortcuts"><InlineText>{editing ? '数字键 1–5 · ← 取消修改' : '数字键 1–5 · ← 上一题'}</InlineText></span>
                </p>
              </div>
              <ConstitutionChoices firstQuestion={firstQuestion} questionKey={question.id} labelId={questionId} helpId={helpId}
                options={questionnaire.options} selectedValue={selectedValue} confirming={confirmingAnswer} visible={visible}
                disabled={mutation.isPending} onAnswer={answer} />
            </div>
          ) : mutation.isError ? <Button variant="text" onClick={previous}>返回修改</Button> : null}
        </div>}
        {answering && !editing && actions}
        {error ? <p role="alert" className="constitution-notice num">{error}</p> : null}
        {mutation.isError ? <p role="alert" className="constitution-notice">{editing ? '重新计分失败，可再次保存。原答卷和结果已保留。' : '测评暂未完成，请核对作答或稍后重新提交。'}</p> : null}
        {mutation.isPending ? <p role="status" className="constitution-meta">正在按量表规则计分</p> : null}
      </form>
      {hasSession && disclosureRows}
      {!hasSession && <footer className="constitution-session-footer"><InlineText>答卷仅存本次会话，不入库 · 结束即销毁</InlineText></footer>}
      {!hasSession && disclosureRows}
    </div>
  );
}
