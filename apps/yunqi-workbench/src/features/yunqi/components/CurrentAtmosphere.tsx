import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMotionLevel } from '../../../providers/MotionProvider';
import { useAtmosphereAwake } from '../hooks/useAtmosphereAwake';
import { mapCurrentAtmosphere, isAtmosphereRelated, shichenForPreview,
  type AtmosphereBinding, type ShichenPreview } from '../presentation/current-atmosphere';
import type { LearningViewModel } from '../presentation/map-learning';

export const ATMOSPHERE_MODES = [
  { value: '0', label: '0 原版静态对照', breath: false, orbit: false, care: false, particles: false, resonance: false },
  { value: '1', label: '1 气韵呼吸', breath: true, orbit: false, care: false, particles: false, resonance: false },
  { value: '2', label: '2 天时微轨', breath: false, orbit: true, care: false, particles: false, resonance: false },
  { value: '3', label: '3 时辰微关怀', breath: false, orbit: false, care: true, particles: false, resonance: false },
  { value: '4', label: '4 节气微粒', breath: false, orbit: false, care: false, particles: true, resonance: false },
  { value: '5', label: '5 气机共鸣', breath: false, orbit: false, care: false, particles: false, resonance: true },
  { value: '6', label: '6 黄金融合', breath: true, orbit: true, care: true, particles: false, resonance: true },
] as const;
export type AtmosphereMode = typeof ATMOSPHERE_MODES[number]['value'];
export type AtmosphereAmplitude = 'gentle' | 'balanced' | 'vivid';

type InputKind = 'pointer' | 'focus';
interface BindingOrigin { readonly element: HTMLElement; readonly id: string }
interface Ownership { readonly pointer: BindingOrigin | undefined; readonly focus: BindingOrigin | undefined; readonly kind: InputKind }

function useAtmosphereOwnership(model: ReturnType<typeof mapCurrentAtmosphere>, awake: boolean, mode: AtmosphereMode) {
  const [ownership, setOwnership] = useState<Ownership>({ pointer: undefined, focus: undefined, kind: 'pointer' });
  const latest = useRef(ownership);
  function update(kind: InputKind, element: HTMLElement | undefined, takeOwnership = true) {
    const id = element?.dataset.atmosphereBinding;
    const origin = element && id ? { element, id } : undefined;
    const previous = latest.current;
    const nextKind = takeOwnership ? kind : previous.kind;
    if (previous[kind]?.element === origin?.element && previous[kind]?.id === origin?.id && previous.kind === nextKind) return;
    const next = { ...previous, [kind]: origin, kind: nextKind };
    latest.current = next;
    setOwnership(next);
  }
  useLayoutEffect(() => {
    // The same focused/current card can acquire a new phase or year. Resolve
    // its committed binding before paint rather than keeping the old entity.
    for (const kind of ['pointer', 'focus'] as const) {
      const element = latest.current[kind]?.element;
      const present = element?.isConnected && (kind === 'pointer' || element.contains(document.activeElement));
      update(kind, present ? element : undefined, false);
    }
  }, [model, mode, awake]);
  useEffect(() => { update('pointer', undefined, false); }, [awake, mode]);
  return {
    id: ownership.kind === 'pointer' ? ownership.pointer?.id ?? ownership.focus?.id : ownership.focus?.id,
    setPointer: (element: HTMLElement | undefined) => update('pointer', element, false),
    setFocus: (element: HTMLElement | undefined) => update('focus', element),
    resumePointer: (element: HTMLElement | undefined) => {
      // Once the mouse owns the reading, pointermove never schedules React.
      if (latest.current.kind === 'focus' || !latest.current.pointer) update('pointer', element);
    },
  };
}

function useAtmosphereState(learning: LearningViewModel, onRefreshCurrent?: () => void) {
  const model = useMemo(() => mapCurrentAtmosphere(learning), [learning]);
  const [mode, setMode] = useState<AtmosphereMode>('6');
  const [amplitude, setAmplitude] = useState<AtmosphereAmplitude>('balanced');
  const [preview, setPreview] = useState<ShichenPreview | undefined>();
  const awake = useAtmosphereAwake();
  const level = useMotionLevel();
  const owner = useAtmosphereOwnership(model, awake, mode);
  const config = ATMOSPHERE_MODES.find(item => item.value === mode)!;
  const bindings = useMemo(() => new Map([
    ...Object.values(model.resonance),
    ...model.qi.map(item => item.binding),
    ...model.movements.map(item => item.binding),
  ].map(binding => [binding.id, binding])), [model]);
  const active = awake && mode !== '0' ? bindings.get(owner.id ?? '') : undefined;
  const shichen = preview ? shichenForPreview(preview) : model.shichen;
  return {
    model, mode, setMode, amplitude, setAmplitude, preview, setPreview, shichen,
    returnToLive: () => { setPreview(undefined); onRefreshCurrent?.(); },
    config, awake, level, animated: awake && level === 'full' && mode !== '0',
    active, setPointer: owner.setPointer, setFocus: owner.setFocus, resumePointer: owner.resumePointer,
    related: (binding: AtmosphereBinding) => config.resonance && isAtmosphereRelated(active, binding),
  };
}

type AtmosphereContextValue = ReturnType<typeof useAtmosphereState>;
const AtmosphereContext = createContext<AtmosphereContextValue | undefined>(undefined);
export function useCurrentAtmosphere() { return useContext(AtmosphereContext); }

function bindingAt(target: EventTarget | null, root: HTMLElement): HTMLElement | undefined {
  if (!(target instanceof Element) || !root.contains(target)) return undefined;
  const binding = target.closest<HTMLElement>('[data-atmosphere-binding]');
  return binding && root.contains(binding) ? binding : undefined;
}

export function CurrentAtmosphere({ learning, children, onRefreshCurrent }: {
  readonly learning: LearningViewModel; readonly children: ReactNode; readonly onRefreshCurrent?: () => void;
}) {
  const state = useAtmosphereState(learning, onRefreshCurrent);
  return <AtmosphereContext.Provider value={state}>
    <div className="current-yunqi-page current-overview"
      data-fusion-mode={state.mode} data-fusion-amplitude={state.amplitude}
      data-fusion-running={state.animated} data-fusion-awake={state.awake}
      data-fusion-tint={state.config.care ? state.shichen?.tint : undefined}
      data-fusion-preview={state.preview || undefined}
      onPointerOver={event => {
        if (event.pointerType !== 'touch' && state.awake) state.setPointer(bindingAt(event.target, event.currentTarget));
      }}
      onPointerMove={event => {
        if (event.pointerType !== 'touch' && state.awake) state.resumePointer(bindingAt(event.target, event.currentTarget));
      }}
      onPointerDown={event => {
        if (event.pointerType !== 'touch' && state.awake) state.resumePointer(bindingAt(event.target, event.currentTarget));
      }}
      onPointerOut={event => state.setPointer(bindingAt(event.relatedTarget, event.currentTarget))}
      onFocusCapture={event => state.setFocus(bindingAt(event.target, event.currentTarget))}
      onBlurCapture={event => state.setFocus(bindingAt(event.relatedTarget, event.currentTarget))}
      onKeyDownCapture={event => state.setFocus(bindingAt(event.target, event.currentTarget))}
    >{children}</div>
  </AtmosphereContext.Provider>;
}
