import { useId, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '../../../../components/design/Button';
import { motionMilliseconds } from '../../../../lib/motion';
import { useMotionLevel } from '../../../../providers/MotionProvider';

export function BirthImpactDialog({ replacing, completed, onCancel, onConfirm }: {
  readonly replacing: boolean;
  readonly completed: number;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  const title = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [finish, setFinish] = useState<() => void>();
  const motion = useMotionLevel();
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
  useLayoutEffect(() => {
    if (!finish) return;
    const duration = motion === 'full' ? motionMilliseconds(dialog.current!, '--birth-modal-close') : 0;
    if (!duration) { finish(); return; }
    const timer = setTimeout(finish, duration);
    return () => clearTimeout(timer);
  }, [finish, motion]);

  function close(choice: 'cancel' | 'confirm') {
    setFinish(previous => previous ?? (choice === 'confirm' ? onConfirm : onCancel));
  }

  return <dialog ref={dialog} className="birth-impact" data-closing={finish ? true : undefined}
    role="alertdialog" aria-modal="true" aria-labelledby={title} aria-describedby={description}
    onCancel={event => { event.preventDefault(); close('cancel'); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); close('cancel'); } }}
    onClick={event => { if (event.target === event.currentTarget) close('cancel'); }}>
    <div className="birth-impact__window">
      <h3 id={title}>{replacing ? '替换出生对照？' : '清空本次资料？'}</h3>
      <button type="button" className="birth-impact__close" aria-label="关闭确认框" onClick={() => close('cancel')}><X size={16} aria-hidden="true" /></button>
      <p id={description}>{replacing ? '将替换本次出生资料。' : '将清空本次出生资料。'}<br />
        {completed ? `关联量表已答的 ${completed} 题也将清空。` : '确认后无法撤销。'}</p>
      <div className="birth-impact__actions">
        <Button variant="text" ref={cancel} onClick={() => close('cancel')}>取消</Button>
        <Button variant="primary" onClick={() => close('confirm')}>{replacing ? '确认替换' : '确认清空'}</Button>
      </div>
    </div>
  </dialog>;
}
