import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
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
    const previous = latest.current;
    const nextKind = takeOwnership ? kind : previous.kind;
    if (previous[kind]?.element === element && previous[kind]?.id === id && previous.kind === nextKind) return;
    const origin = element && id ? { element, id } : undefined;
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
    setPointer: (element: HTMLElement | undefined) => update('pointer', element, false),
    dismiss,
    setFocus: (element: HTMLElement | undefined) => update('focus', element),
    resumePointer: (element: HTMLElement | undefined) => update('pointer', element),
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

interface PointerPoint { readonly x: number; readonly y: number }
interface RingPointer { readonly button: HTMLElement; readonly point: PointerPoint }

function withinTriangle(point: PointerPoint, origin: PointerPoint, first: PointerPoint, second: PointerPoint) {
  const side = (start: PointerPoint, end: PointerPoint) =>
    (end.x - start.x) * (point.y - start.y) - (end.y - start.y) * (point.x - start.x);
  const a = side(origin, first);
  const b = side(first, second);
  const c = side(second, origin);
  return (a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0);
}

function onTooltipApproach(point: PointerPoint, origin: PointerPoint, box: DOMRect) {
  const { left, right, top, bottom } = box;
  // The tooltip sits above the ring. Each visible edge makes a corridor from
  // the last hit position, including a sideways approach to a short pill.
  return (origin.y > bottom && withinTriangle(point, origin, { x: left, y: bottom }, { x: right, y: bottom }))
    || (origin.x < left && withinTriangle(point, origin, { x: left, y: top }, { x: left, y: bottom }))
    || (origin.x > right && withinTriangle(point, origin, { x: right, y: top }, { x: right, y: bottom }));
}

export function CurrentAtmosphere({ learning, children }: {
  readonly learning: LearningViewModel; readonly children: ReactNode;
}) {
  const state = useAtmosphereState(learning);
  const { active, dismiss } = state;
  const ringPointer = useRef<RingPointer | undefined>(undefined);
  useEffect(() => { ringPointer.current = undefined; }, [state.awake]);
  useEffect(() => {
    if (!active) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) dismiss();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [active, dismiss]);

  function updatePointer(event: PointerEvent<HTMLDivElement>, set: (element: HTMLElement | undefined) => void) {
    if (event.pointerType === 'touch' || !state.awake) return;
    const target = event.target;
    const binding = bindingAt(target, event.currentTarget);
    const point = { x: event.clientX, y: event.clientY };
    if (binding?.matches('.fusion-ring-hit')) {
      ringPointer.current = { button: binding, point };
    } else {
      const origin = ringPointer.current;
      const dial = origin?.button.closest('.fusion-dial');
      if (origin && dial && target instanceof Element && dial.contains(target)) {
        const tooltip = dial.querySelector<HTMLElement>('.fusion-dial-tooltip');
        if (tooltip && tooltip.dataset.atmosphereBinding === origin.button.dataset.atmosphereBinding &&
            (tooltip.contains(target) || (!binding && onTooltipApproach(point, origin.point, tooltip.getBoundingClientRect())))) {
          set(origin.button);
          return;
        }
      }
      ringPointer.current = undefined;
    }
    set(binding);
  }

  return <AtmosphereContext.Provider value={state}>
    <div className="current-yunqi-page current-overview"
      data-current-fusion="" data-fusion-running={state.animated} data-fusion-awake={state.awake}
      onPointerOver={event => updatePointer(event, state.setPointer)}
      onPointerMove={event => updatePointer(event, state.resumePointer)}
      onPointerDown={event => updatePointer(event, state.resumePointer)}
      onPointerLeave={() => {
        ringPointer.current = undefined;
        state.setPointer(undefined);
      }}
      onFocusCapture={event => state.setFocus(bindingAt(event.target, event.currentTarget))}
      onBlurCapture={event => state.setFocus(bindingAt(event.relatedTarget, event.currentTarget))}
      onKeyDownCapture={event => state.setFocus(bindingAt(event.target, event.currentTarget))}
    >{children}</div>
  </AtmosphereContext.Provider>;
}
