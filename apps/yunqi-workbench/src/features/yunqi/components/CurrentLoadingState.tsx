import { InfoCard } from '../../../components/design/InfoCard';

/** Static reservation for the default fusion layout. Only known control and
 * category labels appear before the response; no date, phase or progress does.
 * Reuse the final layout classes so token and compact-height changes agree. */
export function CurrentLoadingState({ message }: { readonly message?: string | undefined }) {
  return <div className="current-overview current-loading" data-fusion-mode="6"
    data-fusion-amplitude="balanced" data-fusion-running="false" data-fusion-awake="false">
    {message && <span className="visually-hidden" role="status">{message}</span>}
    <div className="fusion-controls" aria-hidden="true" inert>
      <label className="fusion-mode">
        <select defaultValue="6" disabled tabIndex={-1} aria-label="观感方案">
          <option value="6">6 黄金融合</option>
        </select>
      </label>
      <div className="ds-segmented-control ds-segmented-control--compact" role="radiogroup" aria-label="动效幅度">
        {['轻柔', '适中', '鲜明'].map(label => <button key={label} type="button" role="radio"
          aria-checked={label === '适中'} disabled tabIndex={-1}>{label}</button>)}
      </div>
    </div>
    <div className="fusion-care" aria-hidden="true" inert><div className="current-loading__line" /></div>
    <div className="current-overview__annual" aria-hidden="true" inert>
      <InfoCard label="全年" meta={<><span className="fusion-live-mark" />交运</>} hint={
        <div className="fusion-surface fusion-annual-relation">
          <div className="fusion-surface__body">
            <span className="ds-relation">
              <span className="ds-relation__chip current-loading__block">&nbsp;</span>
              <span className="ds-relation__explanation current-loading__block">&nbsp;</span>
            </span>
          </div>
        </div>
      }>
        <div className="fusion-surface fusion-wheel-surface">
          <div className="fusion-surface__body">
            <div className="fusion-astrolabe-layout">
              <div className="fusion-shichen-previews">
                {['实时', '巳', '午', '申', '亥'].map(label => <button key={label} type="button"
                  aria-pressed={label === '实时'} disabled tabIndex={-1}>{label}</button>)}
              </div>
              <div className="fusion-astrolabe">
                <div className="current-year-wheel current-loading__block" />
                <div className="current-year-wheel__legend">
                  <span><span className="current-year-wheel__key current-year-wheel__key--qi" />外环 · 六步气</span>
                  <span><span className="current-year-wheel__key current-year-wheel__key--movement" />内环 · 五步运</span>
                </div>
                <div className="fusion-inspection-caption current-loading__line" />
              </div>
            </div>
          </div>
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
