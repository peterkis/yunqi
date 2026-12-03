import { SegmentedControl } from '../../../components/design/SegmentedControl';
import { SHICHEN_PREVIEWS } from '../presentation/current-atmosphere';
import { ATMOSPHERE_MODES, useCurrentAtmosphere, type AtmosphereAmplitude, type AtmosphereMode } from './CurrentAtmosphere';

const AMPLITUDES: readonly { value: AtmosphereAmplitude; label: string }[] = [
  { value: 'gentle', label: '轻柔' }, { value: 'balanced', label: '适中' }, { value: 'vivid', label: '鲜明' },
];

export function AtmosphereControls() {
  const atmosphere = useCurrentAtmosphere()!;
  return <div className="fusion-controls">
    <label className="fusion-mode">
      <span className="visually-hidden">观感方案</span>
      <select aria-label="观感方案" value={atmosphere.mode}
        onChange={event => atmosphere.setMode(event.target.value as AtmosphereMode)}>
        {ATMOSPHERE_MODES.map(mode => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
      </select>
    </label>
    <SegmentedControl label="动效幅度" segments={AMPLITUDES} value={atmosphere.amplitude}
      onChange={atmosphere.setAmplitude} compact slidingIndicator={false} disabled={atmosphere.mode === '0'} />
  </div>;
}

export function ShichenPreviews() {
  const atmosphere = useCurrentAtmosphere()!;
  if (!atmosphere.config.care) return null;
  return <div className="fusion-shichen-previews" role="group" aria-label="时辰天光预览">
    <button type="button" aria-pressed={!atmosphere.preview} onClick={atmosphere.returnToLive}>实时</button>
    {SHICHEN_PREVIEWS.map(branch => <button type="button" key={branch}
      aria-label={'预览' + branch + '时'} aria-pressed={atmosphere.preview === branch}
      onClick={() => atmosphere.setPreview(branch)}>{branch}</button>)}
  </div>;
}

export function AtmosphereCare() {
  const atmosphere = useCurrentAtmosphere()!;
  if (!atmosphere.config.care || !atmosphere.shichen) return null;
  const shichen = atmosphere.shichen;
  return <p className="fusion-care" data-preview={Boolean(atmosphere.preview)}
    title={(atmosphere.preview ? '预览 · ' : '实时 · ') + shichen.label + ' ' + shichen.timeRange + ' · ' + shichen.message}>
    <span className="fusion-care__time">{atmosphere.preview ? '预览' : '实时'} · {shichen.label}</span>
    <span className="fusion-care__message">{shichen.message}</span>
  </p>;
}

export function AtmosphereLiveMark() {
  const atmosphere = useCurrentAtmosphere();
  return atmosphere?.config.care ? <span className="fusion-live-mark" aria-hidden="true"><span className="fusion-live-halo fusion-loop" /></span> : null;
}
