import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { InfoCard } from '../../../components/design/InfoCard';
import { InlineText } from '../../../components/design/InlineText';
import { MoreRowChevron, MoreRowSummary } from '../../../components/design/MoreRow';
import { QuoteBlock } from '../../../components/design/QuoteBlock';
import { PanelSummary } from '../../../components/layout/PanelSummary';
import { MotionSettings } from '../../../components/layout/MotionSettings';
import { formatMotionDiagnostics } from '../../../lib/motion-diagnostics';
import { useMotion } from '../../../providers/MotionProvider';
import { mapPanelSummary } from '../presentation/panel-summary';
import type { LearningViewModel } from '../presentation/map-learning';
import type { CurrentYunQiViewModel } from '../presentation/view-model';
import { CurrentRelationReading } from './CurrentYunQiParts';
import { StageTimeline } from './StageTimeline';
import { CurrentPeriodGrid } from './CurrentPeriodGrid';
import { CurrentCalculationTimeline } from './CurrentCalculationTimeline';
import { CurrentRuleExplanation } from './CurrentRuleExplanation';
import { RelationReadingSummary } from './RelationReadingSummary';
import { CurrentAtmosphere } from './CurrentAtmosphere';
import { AtmosphereAnnualCard } from './AtmosphereAnnualCard';

export interface CurrentYunQiPageProps {
  readonly viewModel: CurrentYunQiViewModel;
  readonly learning: LearningViewModel;
}

function CurrentMotionDiagnostics() {
  const { level, reason, engine } = useMotion();
  return <p className="current-copy num"><InlineText>{formatMotionDiagnostics(level, reason, engine)}</InlineText></p>;
}

function CurrentDisclosure({ className, label, renderTimeline, children }: {
  readonly className: string;
  readonly label: string;
  readonly renderTimeline: (prepared: boolean) => ReactNode;
  readonly children?: ReactNode;
}) {
  // Keep find-in-page text in the native details. Prepare controls before the
  // first activation and retain them through closing transitions and visits.
  const [prepared, setPrepared] = useState(false);
  const prepare = prepared ? undefined : () => setPrepared(true);
  return <details className={`current-disclosure ${className}`}
    onPointerEnter={prepare} onFocus={prepare} onClick={prepare}
    onToggle={event => { if (event.currentTarget.open) prepare?.(); }}>
    <MoreRowSummary>{label}</MoreRowSummary>
    {renderTimeline(prepared)}
    {children}
  </details>;
}

export function CurrentYunQiPage({ viewModel, learning }: CurrentYunQiPageProps) {
  const { summary, currentStep } = viewModel;
  const movement = learning.currentMovement;
  const passage = learning.currentPassages[0];

  return <CurrentAtmosphere learning={learning}>
    <PanelSummary viewModel={mapPanelSummary(summary, { step: currentStep, relation: learning.currentQi })} />
    <h2 className="visually-hidden">当前五运六气</h2>
    <AtmosphereAnnualCard learning={learning} />

    <div className="current-overview__now">
      <section className="ds-info-card ds-info-card--compact current-period-card" aria-label="当下所处的气与运">
        <CurrentPeriodGrid learning={learning} />
        <details className="current-relations">
          <RelationReadingSummary />
          <div className="current-relations__body">
            <CurrentRelationReading relation={learning.annualRelation} />
            <CurrentRelationReading relation={learning.currentQi} />
          </div>
        </details>
      </section>
    </div>

    <div className="current-overview__quote">
      <InfoCard className="reading-excerpt" compact label={`原文 · ${currentStep.name}`} to="/yunqi/current/classics">
        {passage ? <QuoteBlock compact quote={passage.previewQuote} source={passage.source} /> : <p className="current-copy">此范围暂未收录已核对原文。</p>}
      </InfoCard>
    </div>

    <nav className="current-more" aria-label="更多运气分析">
      <ul className="current-more__list">
        <li><CurrentDisclosure className="current-all-stages" label="其余阶段" renderTimeline={prepared => <>
          <StageTimeline kind="qi" steps={viewModel.timeline} currentStepIndex={currentStep.index} prepared={prepared} />
          <StageTimeline kind="movement" steps={learning.movements} currentStepIndex={movement.index} prepared={prepared} />
        </>} /></li>

        <li><Link className="current-more__row" to={`/yunqi/year/${summary.year}`} state={{ annualStep: currentStep.index }}>年度详情<MoreRowChevron /></Link></li>
        <li><Link className="current-more__row" to="/yunqi/calculate">指定时点<MoreRowChevron /></Link></li>

        <li><CurrentDisclosure className="current-technical" label="计算说明与版本"
          renderTimeline={prepared => <CurrentCalculationTimeline learning={learning} prepared={prepared} />}>
          <CurrentRuleExplanation learning={learning} />
          <InfoCard label="追溯信息">
            <p className="current-copy num"><InlineText>{`YunQi 当前查询 API · ${viewModel.contractId}`}</InlineText></p>
            <p className="current-copy num"><InlineText>{viewModel.ruleVersion}</InlineText></p>
            <CurrentMotionDiagnostics />
            <p className="current-meta">规则实现基线，待正式专家冻结与验证。</p>
          </InfoCard>
        </CurrentDisclosure></li>
        <li><MotionSettings /></li>
      </ul>
    </nav>
  </CurrentAtmosphere>;
}
