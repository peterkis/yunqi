import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Link, useLocation, useMatch, useNavigate, useNavigationType } from 'react-router-dom';
import { usePanelVisits } from '../../../../app/panel-visit-history';
import { Button } from '../../../../components/design/Button';
import { InlineText } from '../../../../components/design/InlineText';
import type { ConstitutionSessionProgress } from '../../../constitution/components/ConstitutionForm';
import { BirthImpactDialog } from './BirthImpactDialog';
import { BirthEntryForm } from './BirthEntryForm';
import { emptyBirthDraft, sameBirthSubmission, type BirthDraft, type BirthSlot, type BirthSubmission } from '../presentation/birth-entry';
import { QuoteBlock } from '../../../../components/design/QuoteBlock';
import { PanelSummary } from '../../../../components/layout/PanelSummary';
import { PanelView } from '../../../../components/layout/PanelView';
import { syncScrollHeader } from '../../../../lib/scroll-header';
import { restoreScrollTabs } from '../../../../lib/scroll-tabs';
import { useSessionVisible } from '../../../../components/layout/SessionVisibility';
import { YunQiTimeDisplay } from '../../../../components/time/YunQiTimeDisplay';
import { YunQiTimeDetails } from '../../../../components/time/YunQiTimeDetails';
import type { useBirthComparison } from '../hooks/useBirthComparison';
import type { BirthPageViewModel } from '../presentation/map-birth-view';
import { RelationReadingSummary } from '../../components/RelationReadingSummary';
import { BirthRelationOverview } from './BirthRelationOverview';
import { BirthComparisonTable } from './BirthComparisonTable';
import { BIRTH_NOTICE, BirthClassicsView, type BirthPassageAnchor, type BirthReadingPosition } from './BirthClassicsView';

interface BirthReadingVisit {
  readonly anchor?: BirthPassageAnchor;
  readonly scope?: BirthPassageAnchor['scope'];
  readonly opener?: WeakRef<HTMLAnchorElement>;
  readonly position?: BirthReadingPosition;
}

// The submitted snapshot stays fixed while the reader navigates, edits a
// draft or answers questions. A successful replacement supplies a new model.
const BirthCalculationDetails = memo(function BirthCalculationDetails({ result }: { readonly result: BirthPageViewModel }) {
  return <details className="birth-technical">
    <summary>计算说明与版本</summary>
    <h3 className="birth-label">当下快照</h3>
    <YunQiTimeDetails entries={result.calculationTimes} />
    {result.candidates.map((candidate) => <section key={candidate.label} aria-label={`${candidate.label}精确时刻`}>
      <h3 className="birth-label">{candidate.label}</h3>
      <YunQiTimeDetails entries={candidate.calculationTimes} />
    </section>)}
    <p className="birth-note num"><InlineText>{`${result.comparison.current.facts.contractId} · ${result.comparison.current.facts.ruleVersion} · ${result.comparison.current.ruleVersion}`}</InlineText></p>
    {result.comparison.current.notes.map((note) => <p className="birth-note" key={note}>{note}</p>)}
  </details>;
});

export function BirthComparisonPage({ comparison, onAssess, linkedProgress, onDiscardAssessment }: {
  readonly comparison: ReturnType<typeof useBirthComparison>;
  readonly linkedProgress?: ConstitutionSessionProgress;
  readonly onAssess: () => void;
  readonly onDiscardAssessment: () => void;
}) {
  const visible = useSessionVisible();
  const guideId = useId();
  // A candidate's interpretation is mounted on first request and retained for a smooth close.
  const [guides, setGuides] = useState<Record<number, boolean | undefined>>({});
  function toggleGuide(index: number) {
    setGuides(previous => ({ ...previous, [index]: !previous[index] }));
  }
  const { result, isPending: pending } = comparison;
  const reading = useMatch('/yunqi/birth/classics') !== null;
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const readingLink = useRef<HTMLAnchorElement>(null);
  const wasReading = useRef(false);
  const resultSummary = useRef<HTMLParagraphElement>(null);
  const [revealResult, setRevealResult] = useState(false);
  const resultVisible = useRef(visible && !reading);
  const readingOpener = useRef<HTMLAnchorElement | null>(null);
  const pendingReadingVisit = useRef<BirthReadingVisit | undefined>(undefined);
  // History keys identify UI visits only. Selections stay in this birth
  // session's memory and are discarded with its response, never serialized.
  const readingVisits = usePanelVisits<BirthReadingVisit>();
  const [readingVersion, setReadingVersion] = useState(0);
  // Only the explicit opening click can seed a new PUSH. A missing POP entry
  // belongs to an invalidated session and starts with the default reading scope.
  const readingVisit = readingVisits.current.get(location.key) ??
    (navigationType === 'PUSH' ? pendingReadingVisit.current : undefined);
  const saveReadingPosition = useCallback((position: BirthReadingPosition) => {
    const visit = readingVisits.current.get(location.key);
    if (visit) readingVisits.current.set(location.key, { ...visit, position });
  }, [location.key]);
  function openReading(event: MouseEvent<HTMLAnchorElement>, anchor?: BirthPassageAnchor) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    pendingReadingVisit.current = { anchor, opener: new WeakRef(event.currentTarget) };
  }
  const impactSequence = useRef(0);
  const [impact, setImpact] = useState<{ id: number; decided?: boolean; request?: BirthSubmission; reference?: string }>();
  function openImpact(request?: BirthSubmission, reference?: string) {
    setImpact({ id: ++impactSequence.current, request, reference });
  }
  const completed = linkedProgress?.completed ?? 0;
  const assessmentLabel = linkedProgress?.reviewing ? '继续核对作答' : linkedProgress?.hasResult ? '查看本次测评结果'
    : linkedProgress?.total ? `继续作答 · 已答 ${completed}/${linkedProgress.total}` : '开始体质测评';
  const sheetOpener = useRef<HTMLButtonElement | null>(null);
  const [editor, setEditor] = useState<{ original: BirthDraft; focus: BirthSlot }>();
  const editing = editor !== undefined;
  const [leaving, setLeaving] = useState(false);
  const finishExit = useCallback(() => setLeaving(false), []);
  function closeEditor() {
    setLeaving(editing && resultVisible.current);
    setEditor(undefined);
  }
  const showForm = !result || editing;
  const wasShowingForm = useRef(showForm);
  const [draft, setDraft] = useState(emptyBirthDraft);
  const [submitted, setSubmitted] = useState<BirthSubmission>();
  const summary = submitted && ('year' in submitted ? `公历 ${submitted.year} 年 · 仅年份`
    : `${submitted.birthDate} · ${submitted.birthTime ?? '时刻不详'}`);
  const [entryVersion, setEntryVersion] = useState(0);
  const [cleared, setCleared] = useState(false);
  const [comparisonDateChanged, setComparisonDateChanged] = useState(false);
  const submitting = useRef(false);
  const error = comparison.isError ? '无法完成对照，请核对出生日期、支持范围和网络后重试。' : undefined;
  function edit(next: BirthDraft) {
    if (comparison.isError) comparison.resetStatus();
    setDraft(next); setCleared(false); setComparisonDateChanged(false);
  }
  function clearDraft() {
    edit({ ...emptyBirthDraft, mode: draft.mode, calendar: draft.calendar });
    setCleared(true);
  }
  function clearSession() {
    readingVisits.current.clear();
    setReadingVersion(version => version + 1);
    setGuides({}); pendingReadingVisit.current = undefined; readingOpener.current = null; setLeaving(false);
    comparison.reset(); onDiscardAssessment(); setEditor(undefined); setSubmitted(undefined);
    setEntryVersion(version => version + 1);
    clearDraft();
  }
  function openEditor(event: MouseEvent<HTMLButtonElement>, intent: 'modify' | 'complete') {
    if (!submitted) return;
    setLeaving(false);
    sheetOpener.current = event.currentTarget;
    const focus = intent === 'modify' ? 'primary' : draft.month ? 'day' : 'month';
    setEditor({ original: draft, focus });
    if (intent === 'modify') {
      const year = 'year' in submitted ? String(submitted.year) : submitted.birthDate.slice(0, 4);
      setDraft({ ...draft, mode: 'year', primary: year,
        selected: 'birthDate' in submitted ? submitted.birthDate : '', ageBeforeYear: undefined, yearBeforeAge: undefined });
    }
    setCleared(false); setComparisonDateChanged(false);
  }
  function cancelEdit() {
    if (!editor || pending) return;
    setDraft(editor.original); closeEditor(); setCleared(false); setComparisonDateChanged(false); comparison.resetStatus();
  }
  useLayoutEffect(() => {
    // Async completion uses the latest committed visibility, not the state
    // captured when the request began in the input page or edit sheet.
    resultVisible.current = visible && !reading;
    if (!resultVisible.current) {
      setImpact(undefined);
      setRevealResult(false);
      setLeaving(false);
    }
  }, [visible, reading]);
  useEffect(() => { if (!visible && editing && !pending) cancelEdit(); }, [visible, editing, pending]);
  useLayoutEffect(() => {
    if (wasShowingForm.current && !showForm && visible && !reading) {
      if (sheetOpener.current?.isConnected) sheetOpener.current.focus({ preventScroll: true });
      else {
        const summary = resultSummary.current;
        const content = summary?.closest('main');
        summary?.focus({ preventScroll: true });
        // A newly submitted comparison starts at the top of its reading pane.
        // Reset the glass header and tabs before the queued scroll event.
        if (content) {
          content.scrollTop = 0;
          syncScrollHeader(content);
          restoreScrollTabs(content, 0, false);
        }
      }
      sheetOpener.current = null;
    }
    wasShowingForm.current = showForm;
  }, [showForm, visible, reading]);
  function submit(request: BirthSubmission, confirmationReferenceDate?: string) {
    if (submitting.current || (impact && !impact.decided)) return;
    if (submitted && sameBirthSubmission(request, submitted)) {
      // The annual request can stay identical while the confirmed form gains a month.
      comparison.resetStatus();
      closeEditor();
      return;
    }
    if (submitted && completed) {
      openImpact(request, confirmationReferenceDate);
      return;
    }
    submitComparison(request, confirmationReferenceDate);
  }
  function submitComparison(request: BirthSubmission, confirmationReferenceDate?: string) {
    if (submitting.current) return;
    submitting.current = true;
    setCleared(false);
    setComparisonDateChanged(false);
    const onSuccess = () => {
      sheetOpener.current = null;
      readingVisits.current.clear();
      // A response can arrive while an old history entry is still mounted.
      setReadingVersion(version => version + 1);
      setGuides({}); pendingReadingVisit.current = undefined; readingOpener.current = null;
      setSubmitted(request);
      setRevealResult(resultVisible.current);
      onDiscardAssessment();
      closeEditor();
    };
    const callbacks = {
      onSuccess, confirmationReferenceDate, onDateChanged: () => setComparisonDateChanged(true),
      onSettled: () => { submitting.current = false; },
    };
    comparison.submit(request, callbacks);
  }
  useLayoutEffect(() => {
    if (!reading || !result) return;
    let visit = readingVisits.current.get(location.key);
    if (!visit) {
      visit = readingVisit ?? {};
      readingVisits.current.set(location.key, visit);
    }
    pendingReadingVisit.current = undefined;
    readingOpener.current = visit.opener?.deref() ?? null;
  }, [location.key, reading, result, readingVisit]);
  useLayoutEffect(() => {
    if (wasReading.current && !reading && visible) (readingOpener.current ?? readingLink.current)?.focus({ preventScroll: true });
    wasReading.current = reading;
  }, [reading, visible]);
  return (
    <div className={reading ? 'birth-page birth-page--reading' : result ? 'birth-page' : 'birth-page birth-page--entry'}>
      {result && <PanelSummary source="先天对照时的当下" viewModel={result.summary} />}
      {!reading && result && <PanelView actions={<div className="birth-actions" inert={editing || undefined} aria-hidden={editing || undefined}>
        <Button data-return-focus="birth-assessment-entry" disabled={editing} variant={editing ? 'secondary' : 'primary'} onClick={onAssess}>{assessmentLabel}</Button>
      </div>} />}
      {(showForm || leaving) && visible && !reading && <BirthEntryForm key={entryVersion} variant={editing || leaving ? 'sheet' : 'inline'} closing={leaving} onExited={finishExit} initialFocus={editor?.focus} draft={draft} onEdit={edit}
        onClear={editing ? clearDraft : () => openImpact()} cleared={cleared} onConfirm={submit} pending={pending} error={error} comparisonDateChanged={comparisonDateChanged}
        onReturn={editing ? cancelEdit : undefined} />}
      {impact && visible && !reading && <BirthImpactDialog key={'impact-' + impact.id} replacing={!!impact.request} completed={completed}
        onExit={() => setImpact(current => current?.id === impact.id ? undefined : current)}
        onCancel={() => setImpact(current => current?.id === impact.id ? { ...current, decided: true } : current)}
        onConfirm={() => {
          setImpact(current => current?.id === impact.id ? { ...current, decided: true } : current);
          if (impact.request) submitComparison(impact.request, impact.reference);
          else clearSession();
        }} />}
      <div className="birth-view" hidden={reading || !result} inert={editing || undefined} aria-hidden={editing || undefined}>
        <h2 className="visually-hidden">出生运气对照</h2>
        <div className="birth-input-region">
          {result && <div className="birth-input-summary" role="group" aria-label="出生资料摘要">
            <span className="num"><InlineText>{summary + ' · '}</InlineText></span>
            <Button variant="text" onClick={event => openEditor(event, 'modify')}>修改</Button>
            <Button variant="text" onClick={() => openImpact()}>清空本次资料</Button>
          </div>}
        </div>
        {pending ? <p role="status" className="birth-note">正在计算出生与当前运气</p> : null}
        {result ? (
          <section aria-label="出生与当前运气对照结果" className="birth-results" data-reveal={revealResult || undefined}>
            <p ref={resultSummary} tabIndex={-1} className={result.candidateMeta ? 'birth-candidate-meta birth-note' : 'birth-api-message'}><InlineText>{result.candidateMeta ?? result.comparison.message}</InlineText></p>
            <div className="birth-tables" data-multiple={result.candidates.length > 1 || undefined}>
              {result.candidates.map((candidate, index) => (
                <article key={`${candidate.from.localTime}-${index}`} aria-label={candidate.label}>
                  <div className="birth-candidate-card birth-card">
                    {!result.candidateMeta && (result.comparison.birthPrecision !== 'time' ? (
                      <div className="birth-candidate-interval birth-note">
                        {(result.comparison.ambiguous || result.comparison.birthPrecision === 'year') && <h3 className="birth-label">{candidate.label}</h3>}
                        <span className="birth-interval-label">可能出生区间</span>
                        <span className="birth-interval-range num">
                          <span>{result.comparison.birthPrecision === 'year' ? candidate.from.localTime.slice(0, 16).replace('T', ' ') : <YunQiTimeDisplay value={candidate.from} variant="compact" />}</span>
                          {' '}<span>至 {result.comparison.birthPrecision === 'year' ? candidate.until.localTime.slice(0, 16).replace('T', ' ') : <YunQiTimeDisplay value={candidate.until} variant="compact" />}</span>
                        </span>
                      </div>
                    ) : <p className="birth-candidate-time birth-note">出生时刻：<YunQiTimeDisplay value={candidate.birthTime!} variant="compact" /></p>)}
                    <BirthComparisonTable candidate={candidate} current={result} />
                    <RelationReadingSummary expanded={Boolean(guides[index])} controls={`${guideId}-${index}`}
                      onToggle={() => toggleGuide(index)} />
                  </div>
                  <div data-disclosure-panel="" id={`${guideId}-${index}`} hidden={!guides[index]} inert={!guides[index]}>
                    {guides[index] !== undefined && <div className="birth-relation-details"><BirthRelationOverview rows={candidate.rows} /></div>}
                  </div>
                </article>
              ))}
            </div>
            {result.comparison.birthPrecision === 'year' && <Button variant="secondary" data-birth-complete="" onClick={event => openEditor(event, 'complete')}>补全生日后查看所处气与所处运</Button>}
            {/* Return focus follows the actual link for the lifetime of this birth session. */}
            <section key={readingVersion} className="birth-excerpts" aria-label="先天原文线索">
              <header className="birth-excerpts__header"><h3 className="birth-label">先天原文线索</h3><Link ref={readingLink} to="/yunqi/birth/classics" onClick={event => openReading(event)}>全部原文<svg className="birth-link-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg></Link></header>
              {result.candidates.map((candidate, index) => <div className="birth-excerpts__candidate" key={`${candidate.from.localTime}-${index}`}>
                {result.comparison.ambiguous ? <h4 className="birth-label">{candidate.label}</h4> : null}
                {candidate.excerpts.map((passage) => <div className="birth-excerpt reading-excerpt jade-card" data-element={passage.element} key={passage.id}>
                  <Link to="/yunqi/birth/classics" className="ds-quote-block__label birth-passage-link"
                    aria-label={`读原文 · ${candidate.label} · ${passage.label}`} onClick={event => openReading(event,
                      { candidate: index, passage: passage.id, scope: passage.scope })}>{passage.label}<span aria-hidden="true"> ›</span></Link>
                  <QuoteBlock compact quote={passage.excerpt} source={passage.source} />
                </div>)}
                {candidate.excerpts.length === 0 ? <p className="birth-note">此范围暂未收录已核对原文。</p> : null}
              </div>)}
              <p className="birth-notice">{BIRTH_NOTICE}</p>
            </section>
            <BirthCalculationDetails result={result} />
          </section>
        ) : null}
      </div>
      {reading && (result ? <BirthClassicsView key={`${readingVersion}:${location.key}`} viewModel={result} anchor={readingVisit?.anchor} initialScope={readingVisit?.scope}
        initialPosition={readingVisit?.position} onSavePosition={saveReadingPosition}
        onScopeChange={scope => readingVisits.current.set(location.key, { ...readingVisits.current.get(location.key), scope })} /> : (
        <section className="birth-classics" aria-label="先天原文与释义">
          <p className="birth-note">本页尚无出生对照，请先填写出生资料。</p>
          <Button variant="secondary" onClick={() => navigate('/yunqi/birth')}>返回出生输入</Button>
        </section>
      ))}
    </div>
  );
}
