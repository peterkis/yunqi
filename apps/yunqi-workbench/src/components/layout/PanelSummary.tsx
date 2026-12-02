import { createContext, useContext, useEffect } from 'react';
import type { PanelSummaryViewModel } from '../../features/yunqi/presentation/panel-summary';

export const PanelSummaryContext = createContext<
  ((summary: PanelSummaryViewModel | undefined) => void) | undefined
>(undefined);

/** Publish only the snapshot already visible in this view. Unmounting or hiding
 * a result releases it; the shell never starts a query to populate the notch. */
export function PanelSummary({ viewModel, source = '当下' }: {
  readonly viewModel: PanelSummaryViewModel;
  readonly source?: PanelSummaryViewModel['source'];
}) {
  const publish = useContext(PanelSummaryContext);
  const { year, ganzhi, annual, yearElement, yearProgress, sitian, sitianElement,
    zaiquan, zaiquanElement, stage, guestQi, guestElement, relation } = viewModel;
  const label = relation?.label;
  const badgeLabel = relation?.badgeLabel;
  const explanation = relation?.explanation;
  const tone = relation?.tone;
  useEffect(() => {
    publish?.({
      source, year, ganzhi, annual, yearElement, yearProgress, sitian, sitianElement,
      zaiquan, zaiquanElement, stage, guestQi, guestElement,
      relation: label && badgeLabel && explanation && tone ? { label, badgeLabel, explanation, tone } : undefined,
    });
    return () => publish?.(undefined);
  }, [publish, source, year, ganzhi, annual, yearElement, yearProgress, sitian, sitianElement,
    zaiquan, zaiquanElement, stage, guestQi, guestElement, label, badgeLabel, explanation, tone]);
  return null;
}
