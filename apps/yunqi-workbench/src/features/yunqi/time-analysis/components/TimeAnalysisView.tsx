import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { slideFade } from '../../../../app/navigation-transition';
import { useMotionInFlightObserver, useMotionLevel } from '../../../../providers/MotionProvider';
import { getPanelRoute } from '../../../../app/routes';
import { PanelView } from '../../../../components/layout/PanelView';
import { PanelSummary } from '../../../../components/layout/PanelSummary';
import { mapPanelSummary } from '../../presentation/panel-summary';
import { useCalculateYunQiMutation } from '../../hooks/useCalculateYunQiMutation';
import { mapTimeAnalysisYunQi } from '../../presentation/map-time-analysis-yunqi';
import {
  draftDate, draftClock, normalizeBeijingDateTimeInput, splitTimeInput, type TimeDraft,
} from '../time-input';
import { TimeAnalysisPage } from './TimeAnalysisPage';
import { useTimeAnchorSnapshot } from '../useTimeAnchorSnapshot';
import type { TimeAnchor, TimeInputError } from './TimeAnalysisForm';

const genericInputError: TimeInputError = { message: '请输入有效的日期和时刻' };

export function TimeAnalysisView() {
  const mutation = useCalculateYunQiMutation();
  const level = useMotionLevel();
  const motion = useRef(level);
  const observeInFlight = useMotionInFlightObserver();
  const submitting = useRef(false);
  useLayoutEffect(() => { motion.current = level; }, [level]);
  useLayoutEffect(() => () => { submitting.current = false; }, []);
  const navigate = useNavigate();
  const location = useLocation();
  const route = getPanelRoute(location.pathname, location.state);
  const [editingResult, setEditingResult] = useState(false);
  const snapshot = useTimeAnchorSnapshot();
  const [draft, setDraft] = useState(() => splitTimeInput(snapshot.cached?.now));
  const inputValue = draftDate(draft) + 'T' + draftClock(draft);
  const [inputError, setInputError] = useState<TimeInputError | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [viewModel, setViewModel] = useState<
    ReturnType<typeof mapTimeAnalysisYunQi> | null
  >(null);

  // A successful response can precede the native snapshot callback. Keep the
  // same pending form on screen, including its disabled submit button, until
  // that callback commits the complete result.
  const isPending = !viewModel && (mutation.isPending || mutation.isSuccess);

  function handleInputChange(value: TimeDraft) {
    snapshot.refresh.reset();
    setDraft(value);
    setInputError(null);
    if (!isPending) {
      mutation.reset();
    }
    if (viewModel !== null) {
      setIsDirty(true);
    }
  }

  function fillAnchor(anchor: TimeAnchor) {
    if (anchor === 'midnight' && draftDate(draft)) {
      handleInputChange({ ...draft, hour: '00', minute: '00', second: '00' });
      return;
    }
    if (anchor === 'boundary' && snapshot.cached) {
      handleInputChange(splitTimeInput(snapshot.cached.boundary));
      return;
    }
    snapshot.refresh.mutate(undefined, { onSuccess: fresh => {
      const value = anchor === 'boundary' ? fresh.boundary
        : anchor === 'midnight' ? fresh.now.slice(0, 10) + 'T00:00:00' : fresh.now;
      handleInputChange(splitTimeInput(value));
    } });
  }

  function submitNormalizedDateTime(apiDateTime: string) {
    if (submitting.current) return;
    submitting.current = true;
    const submittedPath = window.location.pathname;
    // Browser Back changes the URL before its own snapshot commits the route.
    const stillHere = () => submitting.current && window.location.pathname === submittedPath;
    snapshot.refresh.reset();
    setInputError(null);
    setIsDirty(false);
    setEditingResult(false);
    setViewModel(null);
    mutation.mutate(
      { dateTime: apiDateTime },
      {
        onSuccess: (data) => {
          if (!stillHere()) return;
          const result = mapTimeAnalysisYunQi(data);
          slideFade(() => {
            if (!stillHere()) return;
            submitting.current = false;
            setViewModel(result);
          }, motion.current, 'forward', { onStart: observeInFlight });
        },
        onError: () => {
          submitting.current = false;
        },
      },
    );
  }

  function showInvalidInput(error = genericInputError) {
    snapshot.refresh.reset();
    mutation.reset();
    setIsDirty(false);
    setEditingResult(false);
    setViewModel(null);
    setInputError(error);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeBeijingDateTimeInput(inputValue);

    if (!normalized.ok) {
      showInvalidInput();
      return;
    }

    submitNormalizedDateTime(normalized.apiDateTime);
  }

  function handleRetry() {
    const normalized = normalizeBeijingDateTimeInput(inputValue);

    if (!normalized.ok) {
      setInputError(genericInputError);
      return;
    }

    submitNormalizedDateTime(normalized.apiDateTime);
  }

  const showingResult = !!viewModel && !editingResult && !isDirty && !mutation.isError;
  return (
    <>
    <PanelView drilldown={{ title: '指定时点', onBack: () => {
      if (route.kind !== 'drilldown') return;
      submitting.current = false;
      navigate(route.backTo, { state: route.backState });
    },
      toolbarActions: showingResult ? undefined : <button className="specified-time-now" type="button" onClick={() => fillAnchor('now')}
        disabled={isPending || snapshot.refresh.isPending}>填入此刻</button> }} />
    {showingResult && viewModel && <PanelSummary source="指定时点" viewModel={mapPanelSummary(viewModel.summary)} />}
    <TimeAnalysisPage
      editingResult={editingResult}
      onEditResult={() => setEditingResult(true)}
      inputError={inputError}
      draft={draft}
      anchorYear={snapshot.cached?.year}
      anchorError={snapshot.refresh.isError}
      anchorLoading={snapshot.refresh.isPending}
      onAnchor={fillAnchor}
      isDirty={isDirty}
      isError={mutation.isError}
      isPending={isPending}
      onInputChange={handleInputChange}
      onInvalid={showInvalidInput}
      onRetry={handleRetry}
      onSubmit={handleSubmit}
      viewModel={viewModel}
    />
    </>
  );
}
