import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ClipboardX, Copy } from 'lucide-react';
import { writeClipboardText } from '../../lib/clipboard';
import { Button } from './Button';

export interface CopyButtonProps {
  readonly value: string;
  readonly label?: string;
  readonly successLabel?: string;
  readonly errorLabel?: string;
  readonly active?: boolean;
}

type CopyState = 'idle' | 'pending' | 'success' | 'error';
const FEEDBACK_DURATION_MS = 1800;

/** Copies supplied text; formatting and medical interpretation belong to the caller. */
export function CopyButton({ value, label = '复制', successLabel = '已复制', errorLabel = '未能复制，请手动复制', active = true }: CopyButtonProps) {
  const [state, setState] = useState<CopyState>('idle');
  const [hovered, setHovered] = useState(false);
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const operation = useRef(0);
  const pending = useRef(false);
  const controller = useRef<AbortController | undefined>(undefined);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tooltipId = useId();
  const manualId = useId();
  const enabled = active && value.trim().length > 0;

  useLayoutEffect(() => {
    setState('idle');
    setHovered(false);
    setKeyboardFocused(false);
    setDismissed(false);
    return () => {
      operation.current += 1;
      pending.current = false;
      controller.current?.abort();
      clearTimeout(feedbackTimer.current);
    };
  }, [value, active]);

  const tooltipOpen = enabled && !dismissed && (hovered || keyboardFocused || state === 'success' || state === 'error');
  const tooltipLabel = state === 'success' ? successLabel : state === 'error' ? errorLabel : state === 'pending' ? '正在复制' : label;
  const announcement = active && (state === 'success' || state === 'error') ? tooltipLabel : '';

  useEffect(() => {
    if (!tooltipOpen) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') setDismissed(true); };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [tooltipOpen]);

  async function copy() {
    if (!enabled || pending.current) return;
    const current = ++operation.current;
    const request = new AbortController();
    controller.current = request;
    pending.current = true;
    clearTimeout(feedbackTimer.current);
    setDismissed(false);
    setState('pending');
    try {
      await writeClipboardText(value, request.signal);
      if (operation.current !== current) return;
      pending.current = false;
      setState('success');
      feedbackTimer.current = setTimeout(() => {
        if (operation.current === current) setState('idle');
      }, FEEDBACK_DURATION_MS);
    } catch {
      if (operation.current !== current) return;
      pending.current = false;
      setState('error');
    }
  }

  const Icon = state === 'success' ? Check : state === 'error' ? ClipboardX : Copy;
  return <div className="ds-copy" data-copy-state={state}>
    <span className="ds-copy__anchor"
      onPointerEnter={event => { if (event.pointerType !== 'touch') { setHovered(true); setDismissed(false); } }}
      onPointerLeave={event => {
        if (event.pointerType === 'touch' || (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) return;
        setHovered(false);
        if (!keyboardFocused) setDismissed(true);
      }}>
      <Button variant="icon" type="button" aria-label={label} disabled={!enabled}
        aria-disabled={state === 'pending' || undefined} aria-busy={state === 'pending' || undefined}
        aria-describedby={tooltipOpen ? tooltipId : undefined}
        onPointerDown={() => setKeyboardFocused(false)}
        onFocus={event => {
          const focusVisible = event.currentTarget.matches(':focus-visible');
          setKeyboardFocused(focusVisible);
          // Selection fallback restores focus while the write is still pending.
          if (focusVisible && !pending.current) setDismissed(false);
        }}
        onBlur={() => {
          setKeyboardFocused(false);
          if (!hovered && !pending.current) setDismissed(true);
        }}
        onClick={event => {
          if (event.detail === 0 && event.currentTarget.matches(':focus-visible')) setKeyboardFocused(true);
          void copy();
        }}>
        <span className="ds-copy__icon" key={state} aria-hidden="true"><Icon /></span>
      </Button>
      {tooltipOpen && <span className="ds-copy__tooltip ds-tooltip-surface" id={tooltipId} role="tooltip">{tooltipLabel}</span>}
    </span>
    <span className="visually-hidden" aria-live="polite" aria-atomic="true" role={announcement ? 'status' : undefined}>{announcement}</span>
    {active && state === 'error' && <div className="ds-copy__manual">
      <label htmlFor={manualId}>手动复制文本</label>
      <p>选中文本后使用系统复制快捷键或菜单。</p>
      <textarea id={manualId} readOnly value={value} rows={4} onFocus={event => event.currentTarget.select()} />
    </div>}
  </div>;
}
