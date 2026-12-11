import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { ScaleOption } from '../../../components/design/ScaleOption';
import type { ConstitutionQuestionnaireViewModel } from '../presentation/map-constitution';

interface Point { readonly x: number; readonly y: number }

interface ConstitutionChoicesProps {
  readonly firstQuestion: boolean;
  readonly questionKey: string;
  readonly labelId: string;
  readonly helpId: string;
  readonly options: ConstitutionQuestionnaireViewModel['options'];
  readonly selectedValue: number | undefined;
  readonly confirming: boolean;
  readonly disabled: boolean;
  readonly visible: boolean;
  readonly onAnswer: (value: number) => void;
}

export function ConstitutionChoices({ firstQuestion, questionKey, labelId, helpId, options, selectedValue, confirming, disabled, visible, onAnswer }: ConstitutionChoicesProps) {
  const [hovered, setHovered] = useState<{ questionKey: string; shortcut: string }>();
  const hoveredShortcut = hovered?.questionKey === questionKey ? hovered.shortcut : undefined;
  const activeHover = visible && !disabled && !confirming ? hoveredShortcut : undefined;
  const backdropRef = useRef<HTMLSpanElement>(null);
  const currentQuestion = useRef(questionKey);
  const lastPointer = useRef<Point | undefined>(undefined);
  // Undefined is unlocked. Null waits for the first position when no prior mouse is known.
  const lockOrigin = useRef<Point | null | undefined>(undefined);

  useLayoutEffect(() => {
    if (currentQuestion.current !== questionKey || !visible) {
      currentQuestion.current = questionKey;
      lockOrigin.current = lastPointer.current ?? null;
      setHovered(undefined);
    } else if (confirming) setHovered(undefined);
  }, [questionKey, visible, confirming]);

  function movePointer(event: PointerEvent<HTMLDivElement>) {
    if (!visible || event.pointerType === 'touch') return;
    const point = { x: event.clientX, y: event.clientY };
    lastPointer.current = point;
    if (confirming || disabled) return;

    const origin = lockOrigin.current;
    if (origin === null) {
      lockOrigin.current = point;
      return;
    }
    if (origin && Math.hypot(point.x - origin.x, point.y - origin.y) <= 3) return;
    lockOrigin.current = undefined;

    const target = event.target instanceof Element ? event.target : null;
    const option = target?.closest<HTMLButtonElement>('button.ds-scale-option:not(:disabled)');
    const shortcut = option?.dataset.shortcut;
    const backdrop = backdropRef.current;
    // Crossing the space between cards keeps the existing target until another card is hit.
    if (!option || !shortcut || shortcut === hoveredShortcut) return;
    if (backdrop) {
      backdrop.style.setProperty('--constitution-answer-backdrop-top', `${option.offsetTop}px`);
      backdrop.style.height = `${option.offsetHeight}px`;
    }
    setHovered({ questionKey, shortcut });
  }

  return <div className="constitution-answer-options" role="radiogroup" data-first-question={firstQuestion || undefined} aria-labelledby={labelId} aria-describedby={helpId}
    aria-disabled={confirming || undefined} data-has-hover={activeHover !== undefined || undefined} onPointerMove={movePointer}
    onPointerDown={event => { if (confirming) event.preventDefault(); }}
    onPointerLeave={() => setHovered(undefined)} onPointerCancel={() => setHovered(undefined)}>
    {firstQuestion && <span ref={backdropRef} className="constitution-answer-backdrop" aria-hidden="true" />}
    {/* A release after advancing must not complete a press on the previous question. */}
    {options.map((option, index) => (
      <ScaleOption key={`${questionKey}:${option.value}`} shortcut={option.value} label={option.label} description={option.description} showDegree
        checked={selectedValue === option.value} disabled={disabled}
        pointerHovered={activeHover === String(option.value)}
        tabIndex={selectedValue === option.value || (selectedValue === undefined && index === 0) ? 0 : -1}
        onSelect={() => onAnswer(option.value)} />
    ))}
  </div>;
}
