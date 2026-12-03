import { InfoCard } from '../../../components/design/InfoCard';
import { YunQiWheelLegend } from './YunQiWheel';

/** Reserve the final card layout while the service supplies the year and time. */
export function CurrentLoadingState({ message }: { readonly message?: string | undefined }) {
  return <div className="current-overview current-loading" data-current-fusion
    data-fusion-running="false" data-fusion-awake="false">
    {message && <span className="visually-hidden" role="status">{message}</span>}
    <div className="fusion-care" aria-hidden="true" inert>
      <span className="fusion-care__dot current-loading__block" />
      <div className="current-loading__line" />
    </div>
    <div className="current-overview__annual" aria-hidden="true" inert>
      <InfoCard label="全年" meta={<span className="fusion-handover"><span className="fusion-live-mark" /><span>交运</span></span>} hint={
        <div className="fusion-surface fusion-annual-relation">
          <div className="fusion-surface__body">
            <span className="ds-relation">
              <span className="ds-relation__chip current-loading__block">&nbsp;</span>
              <span className="ds-relation__explanation current-loading__block">&nbsp;</span>
            </span>
          </div>
        </div>
      }>
        <div className="fusion-astrolabe">
          <div className="fusion-dial"><div className="current-year-wheel current-loading__block" /></div>
          <div className="fusion-inspection-caption" />
          <YunQiWheelLegend />
        </div>
        <div className="current-annual-grid">
          {['岁运', '司天', '在泉'].map(label => <div key={label} className="fusion-surface fusion-annual-value">
            <div className="fusion-surface__body"><dl>
              <dt>{label}</dt><dd className="current-loading__block">&nbsp;</dd>
            </dl></div>
          </div>)}
        </div>
      </InfoCard>
    </div>
    <div className="current-loading__period ds-info-card ds-info-card--compact" aria-hidden="true" inert>
      <div className="current-loading__facts">{[0, 1].map(index => <div className="current-loading__block" key={index} />)}</div>
    </div>
  </div>;
}
