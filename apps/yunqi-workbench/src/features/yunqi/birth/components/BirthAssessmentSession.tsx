import { useEffect, useRef } from 'react';
import { PanelSummary } from '../../../../components/layout/PanelSummary';
import type { ConstitutionSessionProgress } from '../../../constitution/components/ConstitutionForm';
import { ConstitutionAssessmentPanel } from '../../../constitution/components/ConstitutionAssessmentPanel';
import { mapConstitutionContext } from '../../../constitution/presentation/map-constitution';
import { mapPanelSummary } from '../../presentation/panel-summary';
import type { BirthSessionComparison } from '../../presentation/map-learning';

export function BirthAssessmentSession({ comparison, onProgressChange }: {
  readonly onProgressChange: (progress: ConstitutionSessionProgress) => void;
  readonly comparison: BirthSessionComparison;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { current } = comparison;
  useEffect(() => {
    const title = heading.current;
    const active = document.activeElement;
    // A replacement can finish after the clinician has tabbed to another control.
    if (title && (active === document.body || active === title.closest('main'))) title.focus();
  }, []);
  return <section className="constitution-page birth-session" aria-label="本次对照体质测评">
    <PanelSummary source="先天对照时的当下" viewModel={mapPanelSummary(current.facts.summary, { step: current.facts.currentStep, relation: current.currentQi })} />
    <h2 className="visually-hidden" tabIndex={-1} ref={heading}>本次体质测评</h2>
    <ConstitutionAssessmentPanel onProgressChange={onProgressChange} context={mapConstitutionContext(current, comparison)} />
  </section>;
}
