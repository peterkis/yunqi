import { InfoCard } from '../../../components/design/InfoCard';
import { YunQiTimeDisplay } from '../../../components/time/YunQiTimeDisplay';
import type { LearningViewModel } from '../presentation/map-learning';
import { useCurrentAtmosphere } from './CurrentAtmosphere';
import { CurrentElementValue, CurrentRelation } from './CurrentYunQiParts';
import { AtmosphereSurface } from './AtmosphereSurface';
import { AtmosphereLiveMark } from './AtmosphereControls';
import { YunQiAstrolabe } from './YunQiAstrolabe';

export function AtmosphereAnnualCard({ learning }: { readonly learning: LearningViewModel }) {
  const atmosphere = useCurrentAtmosphere()!;
  const { summary, annualElements } = learning.facts;
  const bindings = atmosphere.model.resonance;
  const fields = [
    { label: '岁运', value: summary.suiYun.element + '运' + summary.suiYun.state, element: annualElements.suiYun, binding: bindings.annualMovement },
    { label: '司天', value: summary.sitian, element: annualElements.sitian, binding: bindings.sitian },
    { label: '在泉', value: summary.zaiquan, element: annualElements.zaiquan, binding: bindings.zaiquan },
  ];
  return <div className="current-overview__annual">
    <InfoCard label={'全年 · ' + summary.year}
      meta={<><AtmosphereLiveMark />交运 <YunQiTimeDisplay value={summary.interval.start} variant="compact" /></>}
      hint={<AtmosphereSurface binding={bindings.annualRelation} className="fusion-annual-relation" readOnlyFocus aria-label={'年度关系 · ' + learning.annualRelation.label}>
        <CurrentRelation relation={learning.annualRelation} />
      </AtmosphereSurface>}>
      <AtmosphereSurface binding={bindings.wheel} className="fusion-wheel-surface">
        <YunQiAstrolabe learning={learning} />
      </AtmosphereSurface>
      <div className="current-annual-grid" role="group" aria-label="年度三项">
        {fields.map(field => <AtmosphereSurface key={field.label} binding={field.binding}
          className="fusion-annual-value" readOnlyFocus aria-label={field.label + ' · ' + field.value}>
          <dl><dt>{field.label}</dt><dd><CurrentElementValue element={field.element} label={field.value} /></dd></dl>
        </AtmosphereSurface>)}
      </div>
    </InfoCard>
  </div>;
}
