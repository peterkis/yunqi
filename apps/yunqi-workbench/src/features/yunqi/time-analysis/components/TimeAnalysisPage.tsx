import { syncScrollHeader } from '../../../../lib/scroll-header';
import { Button } from '../../../../components/design/Button';
import { InfoCard } from '../../../../components/design/InfoCard';
import { EmptyState, ErrorState, LoadingState } from '../../../../components/feedback/FeedbackStates';
import { YunQiTimeDisplay } from '../../../../components/time/YunQiTimeDisplay';
import { DrilldownYearSummaryCard } from '../../year-analysis/components/DrilldownYearSummaryCard';
import type { TimeAnalysisYunQiViewModel } from '../../presentation/view-model';
import { TimeAnalysisForm, type TimeAnalysisFormProps } from './TimeAnalysisForm';
import { YUNQI_YEAR_RANGE } from '../../../../lib/yunqi-year-range';
import { TimeAnalysisSixQiRail } from './TimeAnalysisSixQiRail';
import { TimeAnalysisStageDetailPanel } from './TimeAnalysisStageDetailPanel';

export interface TimeAnalysisPageProps extends TimeAnalysisFormProps {
  readonly editingResult: boolean;
  readonly onEditResult: () => void;
  readonly isDirty: boolean;
  readonly isError: boolean;
  readonly onRetry: () => void;
  readonly viewModel: TimeAnalysisYunQiViewModel | null;
}

// Mount a new conclusion only after an explicit successful submission.
// Later renders leave the reader's focus and scroll position alone.
function revealConclusion(element: HTMLParagraphElement | null) {
  if (!element) return;
  element.focus({ preventScroll: true });
  // The result is a new reading surface. Set its top in the same commit as
  // focus, before the browser captures it for the horizontal transition.
  const content = element.closest('main');
  if (content) {
    content.scrollTop = 0;
    syncScrollHeader(content);
  }
}

export function TimeAnalysisPage({
  editingResult,
  onEditResult,
  isDirty,
  isError,
  isPending,
  onRetry,
  viewModel,
  ...form
}: TimeAnalysisPageProps) {
  const result = !isPending && !isDirty && !isError && !editingResult ? viewModel : null;
  return (
    <div className="drilldown-page specified-time-page">
      <header className="specified-time-intro">
        <h1>指定时点分析</h1>
        <p>核对任意日期与时刻的五运六气及所处阶段</p>
      </header>
      {!result && <TimeAnalysisForm {...form} isPending={isPending} focusYearOnMount={editingResult} />}

      {isPending ? (
        <LoadingState message="正在分析指定时点" />
      ) : null}
      {isDirty ? (
        <EmptyState message="输入已修改，请重新分析" />
      ) : null}
      {isError ? (
        <ErrorState message="指定时点分析失败，请重试" onRetry={onRetry} retryLabel="重试" />
      ) : null}
      {result ? (
        <section
          aria-label="指定时点分析结果"
          className="drilldown-page drilldown-time-result"
        >
          <InfoCard label="规范分析时间" compact>
            <div className="drilldown-time-result__time">
              <YunQiTimeDisplay value={result.analysisTime} variant="full" />
              <Button variant="text" type="button" onClick={onEditResult} aria-label="修改分析时点">修改</Button>
            </div>
            <p className="drilldown-copy" role="status" tabIndex={-1} ref={revealConclusion}>分析完成，所选时点位于{result.selectedStage.name}。</p>
          </InfoCard>
          <TimeAnalysisStageDetailPanel
            stage={result.selectedStage}
          />
          <DrilldownYearSummaryCard summary={result.summary} compact />
          <TimeAnalysisSixQiRail
            selectedStageIndex={result.selectedStage.index}
            stages={result.stages}
          />
        </section>
      ) : null}
      <p id="time-analysis-hint" className="specified-time-footnote">
        <span aria-hidden="true">◆</span> 支持 {YUNQI_YEAR_RANGE.min}–{YUNQI_YEAR_RANGE.max} 运气年 · 年界以大寒交节为准
      </p>
    </div>
  );
}
