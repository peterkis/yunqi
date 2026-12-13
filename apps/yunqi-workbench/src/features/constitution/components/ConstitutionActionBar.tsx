import { useCallback, useContext, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '../../../components/design/Button';
import { PanelExpanded, useSessionVisible } from '../../../components/layout/SessionVisibility';
import { stepSpring, type SpringAxis } from '../../../lib/spring';
import { useMotionLevel } from '../../../providers/MotionProvider';

// The reference's 1× jelly spring, with stiffness and damping divided by mass.
const jellyStiffness = 430 / 0.92;
const jellyDamping = 25 / 0.92;
const jellyRest = { distance: 0.0012, speed: 0.004 };

interface Props {
  readonly confirming: boolean;
  readonly onRequest: () => void;
  readonly onCancel: () => void;
  readonly onDestroy: () => void;
  readonly children: ReactNode;
}

export function ConstitutionActionBar({ confirming, onRequest, onCancel, onDestroy, children }: Props) {
  const visible = useSessionVisible();
  const expanded = useContext(PanelExpanded);
  const motion = useMotionLevel();
  const morph = motion === 'full' && typeof ResizeObserver === 'function'
    && typeof requestAnimationFrame === 'function' && typeof cancelAnimationFrame === 'function';
  const bar = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const restoreTriggerFocus = useRef(false);
  const applyGeometry = useRef<(() => void) | undefined>(undefined);
  const spring = useRef<SpringAxis>({ value: Number(confirming), velocity: 0 });
  const cancelAndReturnFocus = useCallback(() => {
    restoreTriggerFocus.current = true;
    onCancel();
  }, [onCancel]);

  useLayoutEffect(() => {
    if (!visible) return;
    if (confirming) cancel.current?.focus({ preventScroll: true });
    else if (restoreTriggerFocus.current) trigger.current?.focus({ preventScroll: true });
    restoreTriggerFocus.current = false;
  }, [confirming, visible]);

  useLayoutEffect(() => {
    const row = bar.current;
    const button = trigger.current;
    const confirmButton = confirm.current;
    if (!morph || !visible || !expanded || !row || !button || !confirmButton) return;

    // Deliveries can contain just the row (resize) or just a button (font swap).
    // Keep layout reads out of the question commit and defer style writes until use.
    const boxes = new Map<Element, ResizeObserverSize>();
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        const box = entry.borderBoxSize?.[0];
        if (box) boxes.set(entry.target, box);
        else boxes.delete(entry.target);
      }
      const rowWidth = boxes.get(row)?.inlineSize;
      const start = boxes.get(button);
      const end = boxes.get(confirmButton);
      if (!rowWidth || !start?.inlineSize || !start.blockSize || !end?.inlineSize || !end.blockSize) {
        applyGeometry.current = undefined;
        return;
      }
      const tokens = getComputedStyle(row);
      const overshoot = parseFloat(tokens.getPropertyValue('--space-4')) || 0;
      const growth = parseFloat(tokens.getPropertyValue('--space-2')) || 0;
      const inset = parseFloat(tokens.getPropertyValue('--space-0_5')) || 0;
      applyGeometry.current = () => {
        row.style.setProperty('--destroy-shell-start-x', String(start.inlineSize / rowWidth));
        row.style.setProperty('--destroy-shell-max-x', String(1 + overshoot / rowWidth));
        row.style.setProperty('--destroy-shell-start-y', String(start.blockSize / (start.blockSize + growth)));
        row.style.setProperty('--destroy-core-start-x', String(start.inlineSize / end.inlineSize));
        row.style.setProperty('--destroy-core-inset-y', String(inset / end.blockSize));
      };
      if (row.hasAttribute('data-destroy-moving')) applyGeometry.current();
    });
    for (const element of [row, button, confirmButton]) observer.observe(element, { box: 'border-box' });
    return () => {
      observer.disconnect();
      applyGeometry.current = undefined;
    };
  }, [expanded, morph, visible]);

  useLayoutEffect(() => {
    const row = bar.current;
    const target = Number(confirming);
    const axis = spring.current;
    // An immediate first click must still expose the real confirmation and
    // focus Cancel, without replaying the spring when the first boxes arrive.
    if (!row || !morph || !visible || !expanded || !applyGeometry.current) {
      axis.value = target;
      axis.velocity = 0;
      return;
    }
    if (axis.value === target && axis.velocity === 0) return;
    applyGeometry.current();

    const paint = () => {
      row.style.setProperty('--destroy-spring', String(axis.value));
      // The destructive action becomes pointer-reachable after its label appears.
      row.toggleAttribute('data-destroy-revealing', confirming && axis.value <= 0.71);
    };
    const clear = () => {
      row.style.removeProperty('--destroy-spring');
      row.removeAttribute('data-destroy-moving');
      row.removeAttribute('data-destroy-revealing');
    };
    let last = performance.now();
    let frame: number;

    // When the target changes, the next loop starts at the painted position and velocity.
    const tick = (now: number) => {
      const settled = stepSpring(axis, target, jellyStiffness, jellyDamping, (now - last) / 1000, jellyRest);
      last = now;
      if (settled) clear();
      else {
        paint();
        frame = requestAnimationFrame(tick);
      }
    };
    row.setAttribute('data-destroy-moving', '');
    paint();
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      clear();
    };
  }, [confirming, expanded, morph, visible]);

  useEffect(() => {
    const row = bar.current;
    if (!confirming || !visible || !expanded || !row) return;
    const doc = row.ownerDocument;
    const dismissOutside = (event: MouseEvent) => {
      if (!event.composedPath().includes(row)) onCancel();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      cancelAndReturnFocus();
    };
    doc.addEventListener('click', dismissOutside, true);
    doc.addEventListener('keydown', dismissOnEscape);
    return () => {
      doc.removeEventListener('click', dismissOutside, true);
      doc.removeEventListener('keydown', dismissOnEscape);
    };
  }, [confirming, visible, expanded, onCancel, cancelAndReturnFocus]);

  const triggerLabel = <><Trash2 aria-hidden="true" />结束并销毁</>;
  return <div ref={bar} className="constitution-actions" data-confirming={confirming || undefined} data-destroy-fluid={morph || undefined}>
    {(morph || !confirming) && <div key="edit" className="constitution-actions__state" inert={confirming} aria-hidden={confirming || undefined}>
      {children}
      <Button ref={trigger} variant="secondary" data-request-destroy onClick={onRequest}>
        {morph ? <span className="constitution-actions__trigger-label">{triggerLabel}</span> : triggerLabel}
      </Button>
    </div>}
    {(morph || confirming) && <div key="confirm" className="constitution-actions__state constitution-actions__state--confirm"
      role="group" aria-label="销毁本次答卷与结果？" inert={!confirming} aria-hidden={!confirming || undefined}>
      <span className="constitution-actions__prompt">销毁本次答卷与结果？</span>
      <Button ref={cancel} variant="text" onClick={cancelAndReturnFocus}>取消</Button>
      <Button ref={confirm} variant="secondary" data-confirm-destroy onClick={onDestroy}><span>确认销毁</span></Button>
    </div>}
  </div>;
}
