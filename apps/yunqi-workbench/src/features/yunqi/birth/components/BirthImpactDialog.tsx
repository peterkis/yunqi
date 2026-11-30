import { useId, useLayoutEffect, useRef } from 'react';
import { Button } from '../../../../components/design/Button';

export function BirthImpactDialog({ replacing, completed, onCancel, onConfirm }: {
  readonly replacing: boolean;
  readonly completed: number;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  const message = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    const opener = document.activeElement;
    if (node.showModal) node.showModal(); else node.setAttribute('open', '');
    cancel.current?.focus();
    return () => {
      if (node.open) node.close?.();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={dialog} className="birth-impact" role="alertdialog" aria-modal="true" aria-labelledby={message}
    onCancel={event => { event.preventDefault(); onCancel(); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); onCancel(); } }}>
    <p id={message}>{replacing ? '替换出生对照将清空' : '将清空本次出生资料及'}关联量表已答的 {completed} 题。</p>
    <div><Button variant="secondary" ref={cancel} onClick={onCancel}>取消</Button>
      <Button variant="text" onClick={onConfirm}>{replacing ? '确认替换' : '确认清空'}</Button></div>
  </dialog>;
}
