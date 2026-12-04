import { useState } from 'react';
import { Navigate, Route, Routes, useMatch, useNavigate } from 'react-router-dom';
import { RetainedSession } from './RetainedSession';
import { InquiryEntryPage } from '../features/inquiry/pages/InquiryEntryPage';
import { CurrentYunQiView } from '../features/yunqi/components/CurrentYunQiView';
import { PanelDaylight } from '../features/yunqi/components/PanelDaylight';
import { CurrentClassicsView } from '../features/yunqi/components/CurrentClassicsView';
import { BirthComparisonPage } from '../features/yunqi/birth/components/BirthComparisonPage';
import { BirthAssessmentSession } from '../features/yunqi/birth/components/BirthAssessmentSession';
import { useBirthComparison } from '../features/yunqi/birth/hooks/useBirthComparison';
import type { ConstitutionSessionProgress } from '../features/constitution/components/ConstitutionForm';
import { ConstitutionPage } from '../features/constitution/pages/ConstitutionPage';
import { TimeAnalysisView } from '../features/yunqi/time-analysis/components/TimeAnalysisView';
import { YearAnalysisLayout } from '../features/yunqi/year-analysis/components/YearAnalysisLayout';
import { YearAnalysisPage } from '../features/yunqi/year-analysis/components/YearAnalysisPage';
import { YearEntryPage } from '../features/yunqi/year-analysis/components/YearEntryPage';
import { NotFoundPage } from './NotFoundPage';

export function AppRoutes() {
  const currentActive = useMatch('/yunqi/current') !== null;
  const birthEntry = useMatch('/yunqi/birth');
  const birthReading = useMatch('/yunqi/birth/classics');
  const birthActive = birthEntry !== null || birthReading !== null;
  const constitutionActive = useMatch('/yunqi/constitution') !== null;
  const navigate = useNavigate();
  const birth = useBirthComparison();
  const assessment = birth.result?.comparison;
  const linkedAssessmentActive = constitutionActive && Boolean(assessment);
  const [answerSession, setAnswerSession] = useState(0);

  const [linkedProgress, setLinkedProgress] = useState<ConstitutionSessionProgress>();
  function discardAssessment() {
    setLinkedProgress(undefined);
    setAnswerSession(id => id + 1);
  }

  function openAssessment() {
    navigate('/yunqi/constitution');
  }
  return (
    <>
    <PanelDaylight
      watchReferenceClock={birthEntry !== null || linkedAssessmentActive}
      preferReferenceClock={birthActive || linkedAssessmentActive}
    />
    <RetainedSession active={currentActive}><CurrentYunQiView /></RetainedSession>
    <RetainedSession active={birthActive}>
      <BirthComparisonPage comparison={birth} onAssess={openAssessment}
        linkedProgress={linkedProgress} onDiscardAssessment={discardAssessment} />
    </RetainedSession>
    <RetainedSession active={constitutionActive && !assessment}><ConstitutionPage /></RetainedSession>
    {assessment && constitutionActive && birth.isPending &&
      <p role="status" className="birth-note">正在替换出生资料，关联量表暂时无法作答。</p>}
    {assessment && <RetainedSession key={answerSession} active={constitutionActive} paused={birth.isPending}>
      <BirthAssessmentSession comparison={assessment} onProgressChange={setLinkedProgress} />
    </RetainedSession>}
    <Routes>
      <Route
        path="/"
        element={<Navigate replace to="/yunqi/current" />}
      />
      <Route path="/yunqi/current" element={null} />
      <Route path="/yunqi/current/classics" element={<CurrentClassicsView />} />
      <Route path="/yunqi/birth" element={null}>
        <Route path="classics" element={null} />
      </Route>
      <Route path="/yunqi/constitution" element={null} />
      <Route
        path="/yunqi/calculate"
        element={<TimeAnalysisView />}
      />
      <Route path="/yunqi/inquiry" element={<InquiryEntryPage />} />
      <Route path="/yunqi/year" element={<YearAnalysisLayout />}>
        <Route index element={<YearEntryPage />} />
        <Route path=":year" element={<YearAnalysisPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </>
  );
}
