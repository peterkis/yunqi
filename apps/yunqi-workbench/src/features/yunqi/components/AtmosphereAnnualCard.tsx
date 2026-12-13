import { useEffect, useRef } from 'react';
import { InfoCard } from '../../../components/design/InfoCard';
import { YunQiTimeDisplay } from '../../../components/time/YunQiTimeDisplay';
import type { LearningViewModel } from '../presentation/map-learning';
import { useCurrentAtmosphere } from './CurrentAtmosphere';
import { CurrentElementValue, CurrentRelation } from './CurrentYunQiParts';
import { AtmosphereSurface } from './AtmosphereSurface';
import { YunQiAstrolabe } from './YunQiAstrolabe';

function QiBreathAuraLayer() {
  return <div className="fusion-annual-aura" aria-hidden="true">
    <span className="fusion-aura-primary fusion-loop" />
    <span className="fusion-aura-secondary fusion-loop" />
    <span className="fusion-aura-core fusion-loop" />
    <span className="fusion-aura-reflection fusion-loop" />
  </div>;
}

export function AtmosphereAnnualCard({ learning }: { readonly learning: LearningViewModel }) {
  const atmosphere = useCurrentAtmosphere()!;
  const annual = useRef<HTMLDivElement>(null);
  // The reader can spend minutes in the timelines below this card. Pause
  // only its decorative loops, without suspending the current-page clock.
  useEffect(() => {
    const card = annual.current;
    if (!card || !atmosphere.animated || typeof IntersectionObserver !== 'function') return;
    let active = true;
    const observer = new IntersectionObserver(entries => {
      const latest = entries.at(-1);
      if (active && latest) card.toggleAttribute('data-annual-offscreen', !latest.isIntersecting);
    }, { root: card.closest('main') });
    observer.observe(card);
    return () => {
      active = false;
      observer.disconnect();
      card.removeAttribute('data-annual-offscreen');
    };
  }, [atmosphere.animated]);
  const { summary, annualElements } = learning.facts;
  const bindings = atmosphere.model.resonance;
  const fields = [
    { label: '岁运', value: summary.suiYun.element + '运' + summary.suiYun.state, element: annualElements.suiYun, binding: bindings.annualMovement },
    { label: '司天', value: summary.sitian, element: annualElements.sitian, binding: bindings.sitian },
    { label: '在泉', value: summary.zaiquan, element: annualElements.zaiquan, binding: bindings.zaiquan },
  ];
  return <div className="current-overview__annual" ref={annual}>
    <InfoCard className="fusion-annual-card" label={'全年 · ' + summary.year}
      meta={<span className="fusion-handover">
        <span className="fusion-live-mark" aria-hidden="true"><span className="fusion-live-halo fusion-loop" /></span>
        <span>交运 <YunQiTimeDisplay value={summary.interval.start} variant="compact" /></span>
      </span>}
      hint={<AtmosphereSurface binding={bindings.annualRelation} className="fusion-annual-relation" readOnlyFocus role="group" aria-label={'年度关系 · ' + learning.annualRelation.label}>
        <CurrentRelation relation={learning.annualRelation} />
      </AtmosphereSurface>}>
      <QiBreathAuraLayer />
      <YunQiAstrolabe learning={learning} />
      <div className="current-annual-grid" role="group" aria-label="年度三项">
        {fields.map(field => <AtmosphereSurface key={field.label} binding={field.binding}
          className="fusion-annual-value" readOnlyFocus role="group" aria-label={field.label + ' · ' + field.value}>
          <dl><dt>{field.label}</dt><dd><CurrentElementValue element={field.element} label={field.value} /></dd></dl>
        </AtmosphereSurface>)}
      </div>
    </InfoCard>
  </div>;
}
