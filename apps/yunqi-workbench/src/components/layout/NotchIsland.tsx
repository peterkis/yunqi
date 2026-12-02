import { Fragment, useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { PanelSummaryViewModel } from '../../features/yunqi/presentation/panel-summary';
import { notchEar, type SetNotchFrame } from '../../lib/notch-geometry';
import { useNotchMotion } from '../../providers/MotionProvider';
import { useNotchMorph } from './useNotchMorph';

interface Props {
  readonly summary?: PanelSummaryViewModel;
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  readonly onRestore: () => void;
  readonly onFrame?: SetNotchFrame;
  readonly restoring: boolean;
  readonly restoreFailed: boolean;
}

type NotchElement = PanelSummaryViewModel['yearElement'];
type NotchRelation = NonNullable<PanelSummaryViewModel['relation']>;

// The service publishes the elapsed fraction to three decimal places.
function annualPercent(ratio: number) {
  return Math.round(ratio * 1000) / 10;
}

function YearProgressRing({ progress }: { readonly progress?: number }) {
  return (
    <svg className="yqt-notch__progress-ring" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle className="yqt-notch__track" cx="8" cy="8" r="6.75" data-static={progress === undefined ? true : undefined} />
      {progress !== undefined && progress > 0 && (
        <circle className="yqt-notch__arc" cx="8" cy="8" r="6.75" pathLength="100"
          strokeDasharray={`${annualPercent(progress)} 100`} transform="rotate(-90 8 8)" />
      )}
    </svg>
  );
}

function ElementDot({ element }: { readonly element?: NotchElement }) {
  return element && <i className="yqt-notch__dot" data-element={element} aria-hidden="true" />;
}

function Separator() {
  return <span className="yqt-notch__separator" aria-hidden="true"><span className="visually-hidden"> · </span></span>;
}

function ExpandArrow() {
  return (
    <svg className="yqt-notch__arrow" viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <path d="M2 8L8 2M2.5 2H8V7.5" />
    </svg>
  );
}

function RelationBadge({ relation, compact }: { readonly relation: NotchRelation; readonly compact?: boolean }) {
  const label = compact ? relation.badgeLabel : relation.label;
  return (
    <span className="yqt-notch__badge" data-tone={relation.tone}>
      {label.split(/\s*·\s*/).map((part, index) => (
        <Fragment key={index}>
          {index > 0 && <Separator />}
          <span>{part}</span>
        </Fragment>
      ))}
    </span>
  );
}

export function NotchIsland({ summary, buttonRef, onRestore, onFrame, restoring, restoreFailed }: Props) {
  const description = useId();
  const previewId = useId();

  const motion = useNotchMotion();
  const [preview, setPreview] = useState(false);
  // A programmatic focus transfer can retain :focus-visible after the mouse takes over.
  const [pointerInput, setPointerInput] = useState(false);
  const target = preview ? 'preview' : 'compact';
  const { initial, failed: regionFailed } = useNotchMorph(buttonRef, target, motion, restoring, onFrame);
  const leave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = useRef(false);
  useEffect(() => () => clearTimeout(leave.current), []);

  function open() {
    clearTimeout(leave.current);
    if (!restoring && !regionFailed) setPreview(true);
  }
  function close() {
    clearTimeout(leave.current);
    hold.current = false;
    setPreview(false);
  }
  useEffect(() => {
    if (!preview) return;
    window.addEventListener('blur', close);
    return () => window.removeEventListener('blur', close);
  }, [preview]);

  const failed = regionFailed || restoreFailed;
  const restoreAction = preview || failed;
  const { width, height } = initial.shape;
  return (
    <button type="button" className="yqt-notch" ref={buttonRef}
      style={{ width, height }} data-motion-phase="settled"
      data-notch-motion={motion} data-state={target} data-error={failed || undefined}
      data-pointer-input={pointerInput || undefined}
      aria-expanded={restoreAction ? undefined : false}
      aria-controls={restoreAction ? 'yunqi-panel' : previewId} aria-describedby={description}
      onBlur={() => { setPointerInput(false); close(); }}
      onClick={() => {
        if (restoring) return;
        if (restoreAction) onRestore();
        else { hold.current = true; open(); }
      }}
      onPointerEnter={event => {
        setPointerInput(true);
        if (event.pointerType !== 'touch') open();
      }}
      onPointerMove={() => { if (!pointerInput) setPointerInput(true); }}
      onPointerDown={() => setPointerInput(true)}
      onPointerLeave={event => {
        if (event.pointerType === 'touch' || hold.current || restoring) return;
        clearTimeout(leave.current);
        leave.current = setTimeout(close, 80);
      }}
      onKeyDown={event => {
        setPointerInput(false);
        if (event.key === 'Escape' && preview) { event.preventDefault(); close(); }
      }}>
      {/* Fractional CSS widths round at layout time. Fill to y=0 so the screen edge remains a hit target. */}
      <svg className="yqt-notch__shell" aria-hidden="true" focusable="false" preserveAspectRatio="none"
        viewBox={`${-notchEar} 0 ${width + 2 * notchEar} ${height}`}>
        <path d={initial.path} data-shell="fill" />
        <path d={initial.rim} className="yqt-notch__hairline" data-shell="rim" />
      </svg>
      <span className="visually-hidden">{restoreAction ? '展开运气通' : '速览运气通'}</span>
      <span className="yqt-notch__clip" style={{ clipPath: `path("${initial.path}")` }}>
        <span className="yqt-notch__compact" aria-hidden={preview || failed}>
          {summary ? <>
            <YearProgressRing progress={summary.yearProgress} />
            <span className="yqt-notch__compact-title">
              <span className="yqt-notch__ganzhi">{summary.ganzhi}</span><Separator />
              <span>{summary.stage ?? summary.annual}</span>
            </span>
            <ElementDot element={summary.guestElement} />
            {summary.relation && <RelationBadge relation={summary.relation} compact />}
          </> : <span className="yqt-notch__compact-title"><span>运气通</span><Separator /><span>教学参考</span></span>}
        </span>
        <span className="yqt-notch__preview" id={previewId} aria-hidden={!preview || failed}>
          <span className="yqt-notch__header" data-notch-row="">
            {summary ? <>
              <YearProgressRing progress={summary.yearProgress} />
              <span className="yqt-notch__year">
                <span className="yqt-notch__ganzhi">{summary.ganzhi}</span><Separator />
                <span>{summary.year} 年度运气</span>
                {summary.source && <><Separator /><span>{summary.source}</span></>}
              </span>
            </> : <span>运气通</span>}
            <span className="yqt-notch__hint" aria-hidden="true"><span>展开</span><ExpandArrow /></span>
          </span>
          <span className="yqt-notch__annual" data-notch-row="">
            {summary ? <>
              <strong>{summary.annual}</strong>
              <span className="yqt-notch__qi-pair">
                <span className="yqt-notch__qi"><ElementDot element={summary.sitianElement} />
                  <span>{summary.sitian}<span className="yqt-notch__role">司天</span></span>
                </span>
                <span className="yqt-notch__qi"><ElementDot element={summary.zaiquanElement} />
                  <span>{summary.zaiquan}<span className="yqt-notch__role">在泉</span></span>
                </span>
              </span>
            </> : <strong>本视图暂无运气摘要</strong>}
          </span>
          {summary?.stage && <span className="yqt-notch__footer" data-notch-row="">
            <span className="yqt-notch__stage">
              <span>{summary.stage}</span>
              {summary.guestQi && <>
                <Separator /><ElementDot element={summary.guestElement} />
                <span>客气{summary.guestQi}</span>
              </>}
            </span>
            {summary.relation && <RelationBadge relation={summary.relation} />}
          </span>}
        </span>
      </span>
      <span hidden id={description}>
        {summary ? `${summary.ganzhi}，${summary.annual}，司天${summary.sitian}，在泉${summary.zaiquan}。` : '本视图暂无运气摘要'}
        {summary?.yearProgress !== undefined && `运气年度进度${annualPercent(summary.yearProgress)}%。`}
        {summary?.stage && `${summary.stage}。`}
        {summary?.guestQi && `客气${summary.guestQi}。`}
        {summary?.relation && `${summary.relation.label}。${summary.relation.explanation}`}
      </span>
      {failed && <span role="alert" className="yqt-notch__error"><span>窗口调整失败，请重试</span><Separator /><span>展开</span><ExpandArrow /></span>}
    </button>
  );
}
