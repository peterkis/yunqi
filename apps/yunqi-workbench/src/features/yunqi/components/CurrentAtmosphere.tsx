import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMotionLevel } from '../../../providers/MotionProvider';
import { useAtmosphereAwake } from '../hooks/useAtmosphereAwake';
import { mapCurrentAtmosphere, isAtmosphereRelated, type AtmosphereBinding } from '../presentation/current-atmosphere';
import type { LearningViewModel } from '../presentation/map-learning';

type InputKind = 'pointer' | 'focus';
interface BindingOrigin { readonly element: HTMLElement; readonly id: string }
interface Ownership { readonly pointer: BindingOrigin | undefined; readonly focus: BindingOrigin | undefined; readonly kind: InputKind }

function useAtmosphereOwnership(model: ReturnType<typeof mapCurrentAtmosphere>, awake: boolean) {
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
  }, [model, awake]);
  useEffect(() => { update('pointer', undefined, false); }, [awake]);
  const dismiss = useCallback(() => {
    const empty: Ownership = { pointer: undefined, focus: undefined, kind: 'focus' };
    latest.current = empty;
    setOwnership(empty);
  }, []);

  return {
    origin: ownership.kind === 'pointer' ? ownership.pointer ?? ownership.focus : ownership.focus,
    setPointer: (element: HTMLElement | undefined, dial: Element | null = null) => {
      // The tooltip and the space leading to it belong to the same dial.
      const previous = latest.current.pointer?.element;
      if (!element && dial && previous?.closest('.fusion-dial') === dial) return;
      update('pointer', element, false);
    },
    dismiss,
    setFocus: (element: HTMLElement | undefined) => update('focus', element),
    resumePointer: (element: HTMLElement | undefined) => {
      // Once the mouse owns the reading, pointermove never schedules React.
      if (latest.current.kind === 'focus' || !latest.current.pointer) update('pointer', element);
    },
  };
}

function useAtmosphereState(learning: LearningViewModel) {
  const model = useMemo(() => mapCurrentAtmosphere(learning), [learning]);
  const awake = useAtmosphereAwake();
  const level = useMotionLevel();
  const owner = useAtmosphereOwnership(model, awake);
  const bindings = useMemo(() => new Map([
    ...model.qi.map(item => item.binding),
    ...model.movements.map(item => item.binding),
    ...Object.values(model.resonance),
  ].map(binding => [binding.id, binding])), [model]);
  const active = awake ? bindings.get(owner.origin?.id ?? '') : undefined;
  return {
    model, awake, animated: awake && level === 'full', active,
    inspectingRing: Boolean(owner.origin?.element.closest('.fusion-dial')),
    setPointer: owner.setPointer, setFocus: owner.setFocus, resumePointer: owner.resumePointer, dismiss: owner.dismiss,
    related: (binding: AtmosphereBinding) => binding.id === model.resonance.annualRelation.id
      ? active?.id === binding.id : isAtmosphereRelated(active, binding),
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

export function CurrentAtmosphere({ learning, children }: {
  readonly learning: LearningViewModel; readonly children: ReactNode;
}) {
  const state = useAtmosphereState(learning);
  const { active, dismiss } = state;
  useEffect(() => {
    if (!active) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) dismiss();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [active, dismiss]);
  return <AtmosphereContext.Provider value={state}>
    <div className="current-yunqi-page current-overview"
      data-current-fusion="" data-fusion-running={state.animated} data-fusion-awake={state.awake}
      data-fusion-tint={state.model.shichen?.tint}
      onPointerOver={event => {
        if (event.pointerType !== 'touch' && state.awake) {
          const target = event.target;
          const dial = target instanceof Element ? target.closest('.fusion-dial') : null;
          state.setPointer(bindingAt(target, event.currentTarget), dial);
        }
      }}
      onPointerMove={event => {
        if (event.pointerType !== 'touch' && state.awake) state.resumePointer(bindingAt(event.target, event.currentTarget));
      }}
      onPointerDown={event => {
        if (event.pointerType !== 'touch' && state.awake) state.resumePointer(bindingAt(event.target, event.currentTarget));
      }}
      onPointerLeave={() => state.setPointer(undefined)}
      onFocusCapture={event => state.setFocus(bindingAt(event.target, event.currentTarget))}
      onBlurCapture={event => state.setFocus(bindingAt(event.relatedTarget, event.currentTarget))}
      onKeyDownCapture={event => state.setFocus(bindingAt(event.target, event.currentTarget))}
    >{children}</div>
  </AtmosphereContext.Provider>;
}
