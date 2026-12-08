import { useLayoutEffect, useRef, useState } from 'react';
import { useSegmentIndicator } from '../../../../components/design/useSegmentIndicator';
import { YunQiTimeDisplay } from '../../../../components/time/YunQiTimeDisplay';
import { PANEL_BEFORE_LEAVE_EVENT, restoreReadingScroll, syncScrollHeader, type ReadingScrollPosition } from '../../../../lib/scroll-header';
import { ClassicsReadingCard, ClassicsReadingNotice } from '../../components/ClassicsReadingCard';
import type { BirthPageViewModel } from '../presentation/map-birth-view';

export const BIRTH_NOTICE = '出生时令结构不等于体质，原文病候是文献线索而非发病预测。请与体质量表、四诊互参。';

export interface BirthPassageAnchor {
  readonly candidate: number;
  readonly passage: string;
  readonly scope: 'annual' | 'period';
}

export interface BirthReadingPosition extends ReadingScrollPosition {
  readonly openDisclosures: readonly string[];
}

/** Shared reading cards and compact range navigation follow prototype board ②.
 * The birth scope is supplied by the mapper, never inferred from today's stage. */
export function BirthClassicsView({ viewModel, anchor, initialScope, initialPosition, onScopeChange, onSavePosition }: {
  readonly viewModel: BirthPageViewModel;
  readonly anchor?: BirthPassageAnchor;
  readonly initialScope?: BirthPassageAnchor['scope'];
  readonly initialPosition?: BirthReadingPosition;
  readonly onScopeChange?: (scope: BirthPassageAnchor['scope']) => void;
  readonly onSavePosition: (position: BirthReadingPosition) => void;
}) {
  const [scope, setScope] = useState(initialScope ?? anchor?.scope ?? (viewModel.comparison.birthPrecision === 'year' ? 'annual' : 'period'));
  // Mount disclosures at their saved size before applying the reading offset.
  const openDisclosures = initialPosition?.openDisclosures ?? [];
  function fullQuoteDisclosure(key: string) {
    return { key, open: openDisclosures.includes(key) };
  }

  function changeScope(next: BirthPassageAnchor['scope']) {
    setScope(next);
    onScopeChange?.(next);
  }
  const readerRef = useRef<HTMLDivElement>(null);
  const selectedPassage = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const reader = readerRef.current;
    if (!reader) return;
    const main = reader.closest('main');
    let active = true;
    const savePosition = () => onSavePosition({
      scrollTop: reader.scrollTop,
      footerHidden: main?.parentElement?.hasAttribute('data-footer-hidden') ?? false,
      openDisclosures: Array.from(reader.querySelectorAll('details[open][data-reading-disclosure]'),
        details => details.getAttribute('data-reading-disclosure')!),
    });
    // Let the shell publish the destination layout and default focus first.
    queueMicrotask(() => {
      if (!active) return;
      const card = selectedPassage.current;
      card?.focus({ preventScroll: true });
      if (initialPosition) {
        if (main) restoreReadingScroll(main, reader, initialPosition);
        else reader.scrollTop = initialPosition.scrollTop;
      } else if (card) {
        card.scrollIntoView?.({ block: 'start', behavior: 'instant' });
        if (main) syncScrollHeader(main);
      }
      main?.addEventListener(PANEL_BEFORE_LEAVE_EVENT, savePosition);
    });
    return () => {
      active = false;
      main?.removeEventListener(PANEL_BEFORE_LEAVE_EVENT, savePosition);
    };
  }, [anchor, initialPosition, onSavePosition]);
  const trackRef = useSegmentIndicator<HTMLElement>(scope);
  return (
    <section className="birth-classics" aria-label="先天原文与释义">
      <h2 className="visually-hidden">先天原文与释义</h2>
      <nav ref={trackRef} className="birth-reading-nav motion-segments" aria-label="出生原文范围">
        <span className="motion-segment-indicator" aria-hidden="true" />
        <button type="button" aria-pressed={scope === 'annual'} onClick={() => changeScope('annual')}>全年</button>
        <button type="button" disabled={viewModel.comparison.birthPrecision === 'year'} aria-pressed={scope === 'period'} onClick={() => changeScope('period')}>出生阶段</button>
      </nav>
      <div ref={readerRef} className="birth-classics__readings" data-panel-scroll="" role="region" aria-label="出生原文阅读区" tabIndex={0}>
      {viewModel.candidates.map((candidate, index) => {
        const readings = scope === 'annual' ? candidate.annualReadings : candidate.periodReadings;
        return <section className="birth-reading-candidate" key={`${candidate.from.localTime}-${index}`} aria-label={`${candidate.label}原文`}>
          <h3 className="birth-label">{candidate.label}</h3>
          {viewModel.comparison.birthPrecision !== 'time' ? <p className="birth-note">可能出生区间（起点包含，终点不包含）：<YunQiTimeDisplay value={candidate.from} variant="compact" /> 至 <YunQiTimeDisplay value={candidate.until} variant="compact" /></p> : null}
          {readings.map(passage => <ClassicsReadingCard key={passage.id} reading={passage.card}
            fullQuoteDisclosure={fullQuoteDisclosure(`${scope}:${index}:${passage.id}`)}
            headingRef={anchor?.candidate === index && anchor.scope === scope && anchor.passage === passage.id ? selectedPassage : undefined} />)}
          {readings.length === 0 ? <p className="birth-note">此范围暂未收录已核对原文。</p> : null}
        </section>;
      })}
      <details className="birth-current-readings" data-reading-disclosure="current" open={openDisclosures.includes('current')}>
        <summary>对照时的当下原文</summary>
        <p className="birth-note">以下原文属于本次响应的当下快照，与出生原文分开阅读。</p>
        {viewModel.currentReadings.map(passage => <ClassicsReadingCard key={passage.id} reading={passage.card}
          fullQuoteDisclosure={fullQuoteDisclosure(`current:${passage.id}`)} />)}
      </details>
      <ClassicsReadingNotice>{BIRTH_NOTICE}</ClassicsReadingNotice>
      </div>
    </section>
  );
}
