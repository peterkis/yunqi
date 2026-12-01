import { useId, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '../../../../components/design/Button';
import { motionMilliseconds } from '../../../../lib/motion';
import { useMotionLevel } from '../../../../providers/MotionProvider';

export function BirthImpactDialog({ replacing, completed, onExit, onConfirm }: {
  readonly replacing: boolean;
  readonly completed: number;
  readonly onExit: () => void;
  readonly onConfirm: () => void;
}) {
  const title = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const decided = useRef(false);
  const [closing, setClosing] = useState<{ replacing: boolean; completed: number; confirmed: boolean; finish: () => void }>();
  const motion = useMotionLevel();
  const display = closing ?? { replacing, completed };
  function releaseModal(node: HTMLDialogElement) {
    if (!node.open) return;
    if (node.close) node.close(); else node.removeAttribute('open');
    const target = opener.current;
    if (target?.isConnected && !target.closest('[hidden], [inert]')) target.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    const node = dialog.current!;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (node.showModal) node.showModal(); else node.setAttribute('open', '');
    cancel.current?.focus();
    return () => releaseModal(node);
  }, []);
  useLayoutEffect(() => {
    if (!closing) return;
    const duration = motion === 'full' ? motionMilliseconds(dialog.current!, '--birth-modal-close') : 0;
    if (!duration) { closing.finish(); return; }
    const timer = setTimeout(closing.finish, duration);
    return () => clearTimeout(timer);
  }, [closing, motion]);

  function close(choice: 'cancel' | 'confirm') {
    if (decided.current) return;
    decided.current = true;
    // Keep the exiting text stable when the accepted operation changes its props.
    // Only visual removal can be cancelled by a route change or motion setting.
    const confirmed = choice === 'confirm';
    setClosing({ replacing, completed, confirmed, finish: onExit });
    if (confirmed) {
      // Release native modal focus before the operation mounts its next target.
      // The display/overlay transition retains only non-interactive exit pixels.
      const node = dialog.current!;
      node.dataset.closing = 'true';
      releaseModal(node);
      onConfirm();
    }
  }

  return <dialog ref={dialog} className="birth-impact" data-closing={closing ? true : undefined}
    inert={closing?.confirmed || undefined} aria-hidden={closing?.confirmed || undefined}
    role="alertdialog" aria-modal={closing?.confirmed ? undefined : true} aria-labelledby={title} aria-describedby={description}
    onCancel={event => { event.preventDefault(); close('cancel'); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); close('cancel'); } }}
    onClick={event => { if (event.target === event.currentTarget) close('cancel'); }}>
    <div className="birth-impact__window">
      <h3 id={title}>{display.replacing ? '替换出生对照？' : '清空本次资料？'}</h3>
      <button type="button" className="birth-impact__close" aria-label="关闭确认框" disabled={!!closing} onClick={() => close('cancel')}><X size={16} aria-hidden="true" /></button>
      <p id={description}>{display.replacing ? '将替换本次出生资料。' : '将清空本次出生资料。'}<br />
        {display.completed ? `关联量表已答的 ${display.completed} 题也将清空。` : '确认后无法撤销。'}</p>
      <div className="birth-impact__actions">
        <Button variant="text" ref={cancel} disabled={!!closing} onClick={() => close('cancel')}>取消</Button>
        <Button variant="primary" disabled={!!closing} onClick={() => close('confirm')}>{display.replacing ? '确认替换' : '确认清空'}</Button>
      </div>
    </div>
  </dialog>;
}
