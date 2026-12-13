import { deferredSession } from './deferred-session';

const loadAssessment = () => import('./assessment-pages');
export const birthPage = deferredSession(() => import('./birth-page').then(m => m.BirthComparisonPage));
export const assessmentPage = deferredSession(() => loadAssessment().then(m => m.ConstitutionPage));
export const linkedAssessmentPage = deferredSession(() => loadAssessment().then(m => m.BirthAssessmentSession));

export function prepareAssessment() {
  void assessmentPage.preload();
  void linkedAssessmentPage.preload();
}
