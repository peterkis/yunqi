import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { PanelSummaryViewModel } from '../../features/yunqi/presentation/panel-summary';
import { motionMilliseconds } from '../../lib/motion';
import { useNotchMotion } from '../../providers/MotionProvider';

interface Props {
  readonly summary?: PanelSummaryViewModel;
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  readonly onRestore: () => void;
  readonly onPreviewChange?: (expanded: boolean) => Promise<void>;
  readonly restoring: boolean;
  readonly restoreFailed: boolean;
}

export function NotchIsland({ summary, buttonRef, onRestore, onPreviewChange, restoring, restoreFailed }: Props) {
  const description = useId();
  const previewId = useId();
  const motion = useNotchMotion();
  const [phase, setPhase] = useState<'compact' | 'opening' | 'preview' | 'closing'>('compact');
  const [regionFailed, setRegionFailed] = useState(false);
  const preview = phase === 'preview';
  const leave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = useRef(false);
  // Serialize native region updates across rapid leave and re-entry.
  const pending = useRef(Promise.resolve());
  useEffect(() => () => clearTimeout(leave.current), []);

  useLayoutEffect(() => {
    if (restoring || (phase !== 'opening' && phase !== 'closing')) return;
    let active = true;
    const opening = phase === 'opening';
    const settle = () => {
      if (!onPreviewChange) { setPhase(opening ? 'preview' : 'compact'); return; }
      pending.current = pending.current.then(async () => {
        if (!active) return;
        try {
          await onPreviewChange(opening);
          if (active) setPhase(opening ? 'preview' : 'compact');
        } catch {
          if (active) { setRegionFailed(true); setPhase(opening ? 'compact' : 'preview'); }
        }
      });
    };
    // Widen the native clip before painting. On exit, retain the preview clip
    // until the shell and both ears fit inside the compact outline.
    const shell = buttonRef.current;
    const delay = !opening && shell && motion !== 'none'
      ? motionMilliseconds(shell, '--notch-shell-lead') + motionMilliseconds(shell, '--notch-shell-duration')
      : 0;
    const timer = delay ? setTimeout(settle, delay) : undefined;
    if (!delay) settle();
    return () => { active = false; clearTimeout(timer); };
  }, [phase, motion, onPreviewChange, restoring, buttonRef]);

  function open() {
    clearTimeout(leave.current);
    if (restoring || regionFailed) return;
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

  const failed = regionFailed || restoreFailed;
  const restoreAction = preview || failed;
  return (
    <button type="button" className="yqt-notch" ref={buttonRef}
      data-notch-motion={motion} data-state={preview ? 'preview' : 'compact'} data-error={failed || undefined}
      aria-expanded={restoreAction ? undefined : false}
      aria-controls={restoreAction ? 'yunqi-panel' : previewId} aria-describedby={description}
      onBlur={close}
      onClick={() => {
        if (restoring) return;
        if (restoreAction) onRestore();
        else { hold.current = true; open(); }
      }}
      onPointerEnter={event => { if (event.pointerType !== 'touch') open(); }}
      onPointerLeave={event => {
        if (event.pointerType === 'touch' || hold.current || restoring) return;
        clearTimeout(leave.current);
        // Allow a short exit and re-entry without interrupting the current morph.
        leave.current = setTimeout(close, 120);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && phase !== 'compact') { event.preventDefault(); close(); }
      }}>
      <span className="visually-hidden">{restoreAction ? '展开运气通' : '速览运气通'}</span>
      <span className="yqt-notch__clip">
        <span className="yqt-notch__compact" aria-hidden={preview || failed}>
          {summary ? <>
            <span className="yqt-notch__seal">{summary.ganzhi}</span>
            <span className="yqt-notch__compact-title">{summary.stage ?? summary.annual}</span>
            {summary.relation && <><i className="yqt-notch__ring" /><span className="yqt-notch__badge">{summary.relation.badgeLabel}</span></>}
          </> : <span>运气通 · 教学参考</span>}
        </span>
        <span className="yqt-notch__preview" id={previewId} aria-hidden={!preview || failed}>
          {summary ? <>
            <span className="yqt-notch__seal">{summary.ganzhi}</span>
            <span className="yqt-notch__facts">
              <span className="yqt-notch__annual"><strong>{summary.annual}</strong><span>司天 {summary.sitian} · 在泉 {summary.zaiquan}</span></span>
              {summary.stage && <span className="yqt-notch__stage"><span>{summary.stage}</span><i className="yqt-notch__ring" />
                <span>客气{summary.guestQi}</span>
                {summary.relation && <span className="yqt-notch__badge">{summary.relation.label}</span>}
              </span>}
            </span>
          </> : <span className="yqt-notch__facts"><strong>运气通</strong><span>本视图暂无运气摘要</span></span>}
          <span className="yqt-notch__hint">展开 ↗</span>
        </span>
      </span>
      <span hidden id={description}>
        {summary ? `${summary.ganzhi}，${summary.annual}，司天${summary.sitian}，在泉${summary.zaiquan}。` : '本视图暂无运气摘要'}
        {summary?.stage && `${summary.stage}，客气${summary.guestQi}。`}
        {summary?.relation && `${summary.relation.label}。${summary.relation.explanation}`}
      </span>
      {failed && <>
        <span className="yqt-notch__hint">展开 ↗</span>
        <span role="alert" className="yqt-notch__error">窗口调整失败，请重试</span>
      </>}
    </button>
  );
}
