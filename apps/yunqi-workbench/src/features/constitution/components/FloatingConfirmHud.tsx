import { useLayoutEffect, useRef, type RefObject } from 'react';

interface FloatingConfirmHudProps {
  readonly id: string;
  readonly open: boolean;
  readonly message: string;
  readonly trigger: RefObject<HTMLButtonElement | null>;
  readonly onDismiss: () => void;
  readonly onConfirm: () => void;
}

export function FloatingConfirmHud({ id, open, message, trigger, onDismiss, onConfirm }: FloatingConfirmHudProps) {
  const hud = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  // Older web clients keep a confirmation in the progress card's own layout.
  const native = typeof HTMLElement.prototype.showPopover === 'function'
    && globalThis.CSS?.supports?.('top: anchor(bottom)') === true;
  useLayoutEffect(() => {
    if (open) {
      if (native) hud.current?.showPopover();
      cancel.current?.focus({ preventScroll: true });
    } else if (native) hud.current?.hidePopover();
  }, [open, native]);

  function cancelAndRestore() {
    onDismiss();
    trigger.current?.focus({ preventScroll: true });
  }

  return <div ref={hud} id={id} popover={native ? 'auto' : undefined} hidden={!native && !open}
    role="alertdialog" aria-modal="false" aria-labelledby={id + '-message'}
    className="constitution-sex-confirmation" inert={!open} aria-hidden={!open}
    onBeforeToggle={event => { if (event.newState === 'closed') onDismiss(); }}
    onKeyDown={!native ? event => { if (event.key === 'Escape') { event.preventDefault(); cancelAndRestore(); } } : undefined}
    onBlur={event => {
      const target = event.relatedTarget;
      if (target !== trigger.current && !event.currentTarget.contains(target)) onDismiss();
    }}>
    <p id={id + '-message'}>{message}</p>
    <button type="button" ref={cancel} onClick={cancelAndRestore}>取消</button>
    <button type="button" className="constitution-sex-confirmation__confirm" onClick={onConfirm}>确认</button>
  </div>;
}
