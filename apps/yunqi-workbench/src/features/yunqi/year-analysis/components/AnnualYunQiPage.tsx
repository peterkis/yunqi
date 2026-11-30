import { useState } from 'react';
import { DrilldownResultNotes } from './DrilldownResultNotes';
import { DrilldownYearSummaryCard } from './DrilldownYearSummaryCard';
import type { AnnualYunQiViewModel } from '../../presentation/view-model';
import { mapCalculationTimes } from '../../presentation/map-drilldown';
import { AnnualSixQiDetailPanel } from './AnnualSixQiDetailPanel';
import { AnnualSixQiSelector } from './AnnualSixQiSelector';

export interface AnnualStageSelection {
  readonly index?: number;
  readonly onSelect: (index: number) => void;
}

export interface AnnualYunQiPageProps {
  readonly selection?: AnnualStageSelection;
  readonly viewModel: AnnualYunQiViewModel;
}

export function AnnualYunQiPage({ viewModel, selection }: AnnualYunQiPageProps) {
  return (
    <AnnualYunQiContent
      key={viewModel.summary.year}
      viewModel={viewModel}
      selection={selection}
    />
  );
}

function AnnualYunQiContent({ viewModel, selection }: AnnualYunQiPageProps) {
  const [localStepIndex, setLocalStepIndex] = useState(
    viewModel.stages[0].index,
  );
  const selectedStepIndex = selection?.index ?? localStepIndex;
  const selected = viewModel.stages.find(
    (stage) => stage.index === selectedStepIndex,
  );

  if (!selected) {
    throw new Error('Selected annual Six-Qi stage is missing');
  }

  return (
    <div className="drilldown-page">
      <DrilldownYearSummaryCard summary={viewModel.summary} />
      <div className="drilldown-page">
        <AnnualSixQiSelector
          onSelect={selection?.onSelect ?? setLocalStepIndex}
          selectedStepIndex={selected.index}
          stages={viewModel.stages}
        />
        <AnnualSixQiDetailPanel stage={selected} />
      </div>
      <DrilldownResultNotes
        explanations={viewModel.explanations}
        dataSource="YunQi 年度查询 API"
        ruleVersion={viewModel.ruleVersion}
        times={mapCalculationTimes(viewModel)}
      />
    </div>
  );
}
