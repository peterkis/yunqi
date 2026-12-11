import { useLayoutEffect, useRef, type RefObject } from 'react';

interface FloatingConfirmHudProps {
  readonly id: string;
  readonly open: boolean;
  readonly nativePopover: boolean;
  readonly message: string;
  readonly trigger: RefObject<HTMLButtonElement | null>;
  readonly onDismiss: () => void;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

export function FloatingConfirmHud({ id, open, nativePopover, message, trigger, onDismiss, onCancel, onConfirm }: FloatingConfirmHudProps) {
  const hud = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (open) {
      if (nativePopover) hud.current?.showPopover();
      cancel.current?.focus({ preventScroll: true });
    } else if (nativePopover) hud.current?.hidePopover();
  }, [open, nativePopover]);

  return <div ref={hud} id={id} popover={nativePopover ? 'auto' : undefined} hidden={!nativePopover && !open}
    role="alertdialog" aria-modal="false" aria-labelledby={id + '-message'}
    className="constitution-sex-confirmation" inert={!open} aria-hidden={!open}
    onBeforeToggle={event => { if (event.newState === 'closed') onDismiss(); }}
    onBlur={event => {
      const target = event.relatedTarget;
      if (target !== trigger.current && !event.currentTarget.contains(target)) onDismiss();
    }}>
    <p id={id + '-message'}>{message}</p>
    <button type="button" ref={cancel} onClick={onCancel}>取消</button>
    <button type="button" className="constitution-sex-confirmation__confirm" onClick={onConfirm}>确认</button>
  </div>;
}
