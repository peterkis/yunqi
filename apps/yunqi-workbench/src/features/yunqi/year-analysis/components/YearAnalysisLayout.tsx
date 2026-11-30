import { annualStepFrom } from '../../../../app/routes';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { InfoCard } from '../../../../components/design/InfoCard';
import { parseYearParam } from '../../../../lib/year-validator';
import { YearSelector } from './YearSelector';

export function YearAnalysisLayout() {
  const { year: yearParam } = useParams<'year'>();
  const yearResult = parseYearParam(yearParam);
  const location = useLocation();
  const navigate = useNavigate();
  const annualStep = annualStepFrom(location.state);
  const origin = yearResult.ok ? { fromAnnualYear: yearResult.year, annualStep } : undefined;
  function selectStep(index: number) {
    // The year remains the URL. History state remembers this public reading
    // choice for both native Back and our explicit drilldown return.
    navigate({ pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: { annualStep: index } });
  }

  return (
    <div className="drilldown-page">
      <InfoCard label="年度查询">
        <h2 className="drilldown-title">选择运气年</h2>
        <p className="drilldown-copy">查看该年的岁运、司天、在泉与六气阶段。</p>
        <YearSelector
          selectedYear={yearResult.ok ? yearResult.year : undefined}
        />
        <nav className="drilldown-more" aria-label="更多">
          <Link to="/yunqi/calculate" state={origin}>指定时点 ›</Link>
          <Link to="/yunqi/inquiry" state={origin}>问诊规划 ›</Link>
        </nav>
      </InfoCard>
      <Outlet context={{ index: annualStep, onSelect: selectStep }} />
    </div>
  );
}
