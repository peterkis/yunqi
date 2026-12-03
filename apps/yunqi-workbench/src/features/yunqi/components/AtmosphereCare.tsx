import { useCurrentAtmosphere } from './CurrentAtmosphere';

export function AtmosphereCare() {
  const shichen = useCurrentAtmosphere()?.model.shichen;
  if (!shichen) return null;
  return <p className="fusion-care" title={shichen.label + ' ' + shichen.timeRange + ' · ' + shichen.message}>
    <span className="fusion-care__dot" aria-hidden="true"><span className="fusion-live-halo fusion-loop" /></span>
    <span className="fusion-care__message">{shichen.label} · {shichen.message}</span>
  </p>;
}
