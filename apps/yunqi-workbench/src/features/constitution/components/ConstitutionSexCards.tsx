/* Card design adapted from ashif_6672's rare-bat-68. See public/licenses/rare-bat-68-MIT.txt. */
import { useContext, useLayoutEffect, useRef } from 'react';
import { ArrowRight, Mars, Venus } from 'lucide-react';
import { SegmentedControl } from '../../../components/design/SegmentedControl';
import { PanelExpanded, useSessionVisible } from '../../../components/layout/SessionVisibility';
import { useMotionLevel } from '../../../providers/MotionProvider';
import type { ConstitutionQuestionnaireViewModel, QuestionnaireSex } from '../presentation/map-constitution';
import { bindEditionParallax, editionDepths } from './edition-parallax';

const editions = [
  { value: 'male', name: '男', label: '男性量表', Icon: Mars },
  { value: 'female', name: '女', label: '女性量表', Icon: Venus },
] as const;

interface ConstitutionSexCardsProps {
  readonly describedBy: string;
  readonly disabled: boolean;
  readonly questions: ConstitutionQuestionnaireViewModel['questions'];
  readonly onChange: (value: QuestionnaireSex) => void;
}

// Resetting an answer session remounts the chooser. Remember only a cursor
// per immutable question list, without keeping that list or any session alive.
const preparedPrompts = new WeakMap<ConstitutionSexCardsProps['questions'], number>();

export function ConstitutionSexCards({ describedBy, disabled, questions, onChange }: ConstitutionSexCardsProps) {
  const cards = useRef<HTMLDivElement>(null);
  const sample = useRef<HTMLSpanElement>(null);
  const visible = useSessionVisible();
  const expanded = useContext(PanelExpanded);
  const level = useMotionLevel();
  const animate = level === 'full' && visible && expanded && !disabled;

  useLayoutEffect(() => {
    if (animate && cards.current) return bindEditionParallax(cards.current);
  }, [animate]);

  // Give the browser a chance to shape one question per idle frame. The
  // actual prompt grid still sizes the selected edition at its current width
  // and font, even on an immediate click or when no idle time is available.
  useLayoutEffect(() => {
    const node = sample.current;
    if (!node || disabled || !visible || !expanded || (preparedPrompts.get(questions) ?? 0) >= questions.length ||
        typeof window.requestIdleCallback !== 'function' || typeof window.cancelIdleCallback !== 'function' ||
        typeof window.requestAnimationFrame !== 'function' || typeof window.cancelAnimationFrame !== 'function') return;
    let frame: number | undefined;
    let idle: number;
    const schedule = () => {
      idle = window.requestIdleCallback(() => {
        frame = window.requestAnimationFrame(() => {
          const index = preparedPrompts.get(questions) ?? 0;
          if (!node.isConnected || document.hidden || !document.hasFocus() || index >= questions.length) {
            delete node.dataset.prompt;
            return;
          }
          // A rare glyph must not fetch an extra font just to prepare the chooser.
          const text = questions[index].text;
          if (document.fonts?.check?.('600 1em "Noto Serif SC"', text)) node.dataset.prompt = text;
          preparedPrompts.set(questions, index + 1);
          schedule();
        });
      });
    };
    schedule();
    return () => {
      window.cancelIdleCallback(idle);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      delete node.dataset.prompt;
    };
  }, [disabled, expanded, questions, visible]);

  return (
    <div ref={cards}>
      <span ref={sample} className="constitution-prompt-sample" aria-hidden="true" inert />
      <SegmentedControl label="量表所用性别" describedBy={describedBy} value="" onChange={onChange}
        disabled={disabled} slidingIndicator={false} segments={editions.map(({ value, name, label, Icon }) => ({
          value,
          label: <span className="constitution-edition" data-edition={value}>
            <span className="visually-hidden">{label}</span>
            <span className="constitution-edition-surface" aria-hidden="true">
              {editionDepths.map(({ depth }) => <span className="constitution-edition-depth" data-depth={depth} key={depth} />)}
              <span className="constitution-edition-grain" />
              <span className="constitution-edition-glaze" />
            </span>
            <span className="constitution-edition-foreground" aria-hidden="true">
              <span className="constitution-edition-top">
                <strong className="constitution-edition-title">{name}</strong>
                <span className="constitution-edition-icon"><Icon strokeWidth={1.45} focusable="false" /></span>
              </span>
              <span className="constitution-edition-action">
                <span>开始作答</span><ArrowRight strokeWidth={1.65} focusable="false" />
              </span>
            </span>
          </span>,
        }))} />
    </div>
  );
}
