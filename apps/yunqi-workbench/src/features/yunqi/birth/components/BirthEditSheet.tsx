import { useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { motionMilliseconds } from '../../../../lib/motion';
import { useMotionLevel } from '../../../../providers/MotionProvider';

type Drag = { pointerId: number; startY: number; height: number; startAmount: number; travel: number };

export function BirthEditSheet({ children, closing, pending, onReturn, onExited }: {
  readonly children: ReactNode;
  readonly closing: boolean;
  readonly pending: boolean;
  readonly onReturn?: () => void;
  readonly onExited?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  const motion = useMotionLevel();

  // Both surfaces follow the same curve. Sample their progress only when an
  // interaction interrupts it; pointer moves write only transform and opacity.
  const readAmount = () => Number.parseFloat(getComputedStyle(scrim.current!).opacity) || 0;
  function setAmount(amount: number) {
    panel.current!.style.transform = `translateY(${(1 - amount) * 100}%)`;
    scrim.current!.style.opacity = String(amount);
  }
  function clearAmount() {
    panel.current!.style.removeProperty('transform');
    scrim.current!.style.removeProperty('opacity');
  }

  useLayoutEffect(() => {
    const node = dialog.current!;
    if (!closing) {
      if (node.open) return;
      // A second click on 修改 can reopen this same dialog while its pixels are leaving.
      const interrupted = node.hasAttribute('data-closing') && motion === 'full';
      if (interrupted) {
        setAmount(readAmount());
        node.dataset.dragging = '';
      }
      delete node.dataset.closing;
      if (node.showModal) node.showModal(); else node.setAttribute('open', '');
      if (interrupted) {
        // Commit the captured position before retargeting the entry transition.
        getComputedStyle(panel.current!).transform;
        delete node.dataset.dragging;
        clearAmount();
      }
      return;
    }
    drag.current = undefined;
    if (node.open) {
      const release = readAmount();
      panel.current!.style.setProperty('--birth-sheet-release-y', `${(1 - release) * 100}%`);
      scrim.current!.style.setProperty('--birth-sheet-release-opacity', String(release));
      node.dataset.closing = '';
      delete node.dataset.dragging;
      clearAmount();
      if (node.close) node.close(); else node.removeAttribute('open');
    }
    const duration = motion === 'full' ? motionMilliseconds(node, '--birth-sheet-close') : 0;
    if (!duration) { onExited?.(); return; }
    const timer = setTimeout(() => onExited?.(), duration);
    return () => clearTimeout(timer);
  }, [closing, motion, onExited]);
  useLayoutEffect(() => {
    const node = dialog.current!;
    return () => { if (node.open) node.close?.(); };
  }, []);

  function start(event: PointerEvent<HTMLDivElement>) {
    if (pending || closing || !event.isPrimary || event.button !== 0) return;
    const node = dialog.current!;
    const height = panel.current!.getBoundingClientRect().height;
    if (!height) return;
    event.preventDefault();
    const startAmount = readAmount();
    drag.current = { pointerId: event.pointerId, startY: event.clientY, height, startAmount, travel: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
    setAmount(startAmount);
    node.dataset.dragging = '';
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    active.travel = event.clientY - active.startY;
    const amount = Math.min(1, Math.max(0, active.startAmount - active.travel / active.height));
    setAmount(amount);
  }
  function release(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (!cancelled) move(event);
    drag.current = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    // On dismissal, keep the released position until the close animation captures it.
    if (!cancelled && !pending && onReturn && active.travel >= Math.min(120, active.height / 3)) {
      onReturn();
    } else {
      const node = dialog.current!;
      delete node.dataset.dragging;
      clearAmount();
    }
  }

  return <dialog ref={dialog} className="birth-edit-sheet" data-lenis-prevent="" data-pending={pending || undefined}
    inert={closing || undefined} aria-hidden={closing || undefined} aria-label="修改出生信息" aria-modal="true"
    onCancel={event => { event.preventDefault(); if (!pending) onReturn?.(); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); if (!pending) onReturn?.(); } }}
    onClick={event => { if (event.target === event.currentTarget && !pending) onReturn?.(); }}>
    <div ref={scrim} className="birth-sheet__scrim" aria-hidden="true" />
    <div ref={panel} className="birth-sheet__panel">
      <div className="birth-sheet__handle" aria-hidden="true" onPointerDown={start} onPointerMove={move}
        onPointerUp={event => release(event, false)} onPointerCancel={event => release(event, true)} onLostPointerCapture={event => release(event, true)} />
      {children}
    </div>
  </dialog>;
}
