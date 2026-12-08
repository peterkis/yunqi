/* Card design adapted from ashif_6672's rare-bat-68. See public/licenses/rare-bat-68-MIT.txt. */
import { useContext, useId, useLayoutEffect, useRef } from 'react';
import { ArrowRight, Mars, Venus } from 'lucide-react';
import { SegmentedControl } from '../../../components/design/SegmentedControl';
import { PanelExpanded, useSessionVisible } from '../../../components/layout/SessionVisibility';
import { useMotionLevel } from '../../../providers/MotionProvider';
import type { QuestionnaireSex } from '../presentation/map-constitution';
import { bindEditionParallax, editionDepths } from './edition-parallax';

const editions = [
  { value: 'male', name: '男', label: '男性量表', Icon: Mars },
  { value: 'female', name: '女', label: '女性量表', Icon: Venus },
] as const;

interface ConstitutionSexCardsProps {
  readonly describedBy: string;
  readonly disabled: boolean;
  readonly onChange: (value: QuestionnaireSex) => void;
}

export function ConstitutionSexCards({ describedBy, disabled, onChange }: ConstitutionSexCardsProps) {
  const cards = useRef<HTMLDivElement>(null);
  const grainId = `constitution-edition-grain-${useId()}`;
  const visible = useSessionVisible();
  const expanded = useContext(PanelExpanded);
  const level = useMotionLevel();
  const animate = level === 'full' && visible && expanded && !disabled;

  useLayoutEffect(() => {
    if (animate && cards.current) return bindEditionParallax(cards.current);
  }, [animate]);

  return (
    <div ref={cards}>
      <svg className="constitution-edition-defs" width="0" height="0" aria-hidden="true" focusable="false">
        <defs>
          <filter id={grainId} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency=".88" numOctaves="2" seed="7" stitchTiles="stitch" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
        </defs>
      </svg>
      <SegmentedControl label="量表所用性别" describedBy={describedBy} value="" onChange={onChange}
        disabled={disabled} slidingIndicator={false} segments={editions.map(({ value, name, label, Icon }) => ({
          value,
          label: <span className="constitution-edition" data-edition={value}>
            <span className="visually-hidden">{label}</span>
            <span className="constitution-edition-surface" aria-hidden="true">
              {editionDepths.map(({ depth }) => <span className="constitution-edition-depth" data-depth={depth} key={depth} />)}
              <svg className="constitution-edition-grain" width="100%" height="100%" focusable="false">
                <rect width="100%" height="100%" filter={`url(#${grainId})`} />
              </svg>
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
