import { useDelayedLoading } from '../../../components/feedback/AsyncState';
import { mapLearning } from '../../yunqi/presentation/map-learning';
import { useLearningCurrentQuery } from '../../yunqi/hooks/useLearningQueries';
import { ConstitutionAssessmentPanel } from '../components/ConstitutionAssessmentPanel';
import { mapConstitutionContext } from '../presentation/map-constitution';
import { PanelSummary } from '../../../components/layout/PanelSummary';
import { mapPanelSummary } from '../../yunqi/presentation/panel-summary';

export function ConstitutionPage() {
  const current = useLearningCurrentQuery();
  const learning = current.data ? mapLearning(current.data) : undefined;
  const waitingForCurrent = !learning && current.isPending;
  const showCurrentLoading = useDelayedLoading(waitingForCurrent);
  const currentPending = <span role="status">正在加载当前运气</span>;
  const currentUnavailable = <>
    <span role="alert">当前运气暂不可用，不影响量表作答</span>{' '}
    <button className="constitution-current-retry" type="button" onClick={() => { void current.refetch(); }}>重试</button>
  </>;
  const currentFallback = showCurrentLoading ? currentPending
    : waitingForCurrent ? '当前快照尚未载入'
    : currentUnavailable;
  return (
    <div className="constitution-page">
      <h2 className="visually-hidden">中医体质测评</h2>
      {learning ? <PanelSummary viewModel={mapPanelSummary(learning.facts.summary, { step: learning.facts.currentStep, relation: learning.currentQi })} /> : null}
      <ConstitutionAssessmentPanel context={learning ? mapConstitutionContext(learning) : undefined} currentFallback={currentFallback} />
    </div>
  );
}
