import { useOutletContext, useParams } from 'react-router-dom';
import { parseYearParam } from '../../../../lib/year-validator';
import type { AnnualStageSelection } from './AnnualYunQiPage';
import { AnnualYunQiView } from './AnnualYunQiView';
import { InvalidYearPage } from './InvalidYearPage';

export function YearAnalysisPage() {
  const { year: yearParam } = useParams<'year'>();
  const result = parseYearParam(yearParam);
  const selection = useOutletContext<AnnualStageSelection>();

  if (!result.ok) {
    return <InvalidYearPage reason={result.reason} />;
  }

  return <AnnualYunQiView year={result.year} selection={selection} />;
}
