import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { PanelSummaryViewModel } from '../../features/yunqi/presentation/panel-summary';
import { motionMilliseconds } from '../../lib/motion';
import { useMotionLevel } from '../../providers/MotionProvider';

interface Props {
  readonly summary?: PanelSummaryViewModel;
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  readonly onRestore: () => void;
  readonly onResize?: (expanded: boolean) => Promise<void>;
  readonly restoring: boolean;
  readonly restoreFailed: boolean;
}

export function NotchIsland({ summary, buttonRef, onRestore, onResize, restoring, restoreFailed }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const description = useId();
  const previewId = useId();
  const level = useMotionLevel();
  const [phase, setPhase] = useState<'compact' | 'opening' | 'preview' | 'closing'>('compact');
  const [resizeFailed, setResizeFailed] = useState(false);
  const preview = phase === 'preview';
  const leave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = useRef(false);
  // Keep the native resize commands in order even across rapid leave/re-entry.
  const pending = useRef(Promise.resolve());
  useEffect(() => () => clearTimeout(leave.current), []);

  useLayoutEffect(() => {
    if (restoring || (phase !== 'opening' && phase !== 'closing')) return;
    let active = true;
    const opening = phase === 'opening';
    const settle = () => {
      if (!onResize) { setPhase(opening ? 'preview' : 'compact'); return; }
      pending.current = pending.current.then(async () => {
        if (!active) return;
        try {
          await onResize(opening);
          if (active) setPhase(opening ? 'preview' : 'compact');
        } catch {
          if (active) { setResizeFailed(true); setPhase(opening ? 'compact' : 'preview'); }
        }
      });
    };
    // Enlarge before painting. On the way out, keep the full native canvas
    // until the shrinking silhouette and its ears fit the compact region.
    const delay = !opening && level === 'full' ? motionMilliseconds(root.current!, '--motion-slow') : 0;
    const timer = delay ? setTimeout(settle, delay) : undefined;
    if (!delay) settle();
    return () => { active = false; clearTimeout(timer); };
  }, [phase, level, onResize, restoring]);

  function open() {
    clearTimeout(leave.current);
    if (restoring || resizeFailed) return;
    setPhase(current => current === 'preview' ? current : 'opening');
  }
  function close() {
    clearTimeout(leave.current);
    hold.current = false;
    setPhase(current => current === 'compact' ? current : 'closing');
  }
  useEffect(() => {
    if (phase !== 'preview' && phase !== 'opening') return;
    window.addEventListener('blur', close);
    return () => window.removeEventListener('blur', close);
  }, [phase]);

  const failed = resizeFailed || restoreFailed;
  const restoreAction = preview || failed;
  return (
    <div className="yqt-notch" data-state={preview ? 'preview' : 'compact'} ref={root} data-error={failed || undefined}
      onDoubleClick={restoring ? undefined : onRestore}
      onPointerEnter={event => { if (event.pointerType !== 'touch') open(); }}
      onPointerLeave={event => {
        if (event.pointerType === 'touch' || hold.current || restoring) return;
        clearTimeout(leave.current);
        // Moving/resizing an HWND can briefly release the pointer at the top edge.
        leave.current = setTimeout(close, 120);
      }}
      onPointerUp={event => {
        if (event.pointerType === 'touch' && preview && !buttonRef.current?.contains(event.target as Node)) close();
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && phase !== 'compact') { event.preventDefault(); close(); }
      }}>
      <div className="yqt-notch__clip" aria-hidden="true">
        <div className="yqt-notch__compact">
          {summary ? <>
            <span className="yqt-notch__seal">{summary.ganzhi}</span>
            <span className="yqt-notch__compact-title">{summary.stage ?? summary.annual}</span>
            {summary.relation && <><i className="yqt-notch__ring" /><span className="yqt-notch__badge">{summary.relation.badgeLabel}</span></>}
          </> : <span>运气通 · 教学参考</span>}
        </div>
        <div className="yqt-notch__preview" id={previewId}>
          {summary ? <>
            <span className="yqt-notch__seal">{summary.ganzhi}</span>
            <div className="yqt-notch__facts">
              <div className="yqt-notch__annual"><strong>{summary.annual}</strong><span>司天 {summary.sitian} · 在泉 {summary.zaiquan}</span></div>
              {summary.stage && <div className="yqt-notch__stage"><span>{summary.stage}</span><i className="yqt-notch__ring" />
                <span>客气{summary.guestQi}</span>
                {summary.relation && <span className="yqt-notch__badge">{summary.relation.label}</span>}
              </div>}
            </div>
          </> : <div className="yqt-notch__facts"><strong>运气通</strong><div>本视图暂无运气摘要</div></div>}
        </div>
      </div>
      <span className="visually-hidden" id={description}>
        {summary ? `${summary.ganzhi}，${summary.annual}，司天${summary.sitian}，在泉${summary.zaiquan}。` : '本视图暂无运气摘要'}
        {summary?.stage && `${summary.stage}，客气${summary.guestQi}。`}
        {summary?.relation && `${summary.relation.label}。${summary.relation.explanation}`}
      </span>
      <button ref={buttonRef} className="yqt-notch__action" type="button"
        aria-label={restoreAction ? '展开运气通' : '速览运气通'} aria-expanded={restoreAction ? undefined : false}
        aria-controls={restoreAction ? 'yunqi-panel' : previewId} aria-describedby={description}
        onBlur={close} onDoubleClick={event => event.stopPropagation()} onClick={() => {
          if (restoring) return;
          if (restoreAction) onRestore();
          else { hold.current = true; open(); }
        }}>
        {restoreAction && <span>展开 ↗</span>}
      </button>
      {failed && <span role="alert" className="yqt-notch__error">窗口调整失败，请重试</span>}
    </div>
  );
}
