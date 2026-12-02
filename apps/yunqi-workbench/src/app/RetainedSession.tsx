import { useContext, useState, type ReactNode } from 'react';
import { PanelSummaryContext } from '../components/layout/PanelSummary';
import { PanelViewContext } from '../components/layout/PanelView';
import { SessionVisibility } from '../components/layout/SessionVisibility';

/** Lazy on first visit, retained only until the application unmounts. Hidden
 * tabs release their shell slots and never write session data to storage. */
export function RetainedSession({ active, paused = false, children }: { readonly active: boolean; readonly paused?: boolean; readonly children: ReactNode }) {
  const visible = active && !paused;
  const [visited, setVisited] = useState(visible);
  const publishView = useContext(PanelViewContext);
  const publishSummary = useContext(PanelSummaryContext);
  if (visible && !visited) setVisited(true);
  if (!visible && !visited) return null;
  return <SessionVisibility.Provider value={visible}>
    <PanelViewContext.Provider value={visible ? publishView : undefined}>
      <PanelSummaryContext.Provider value={visible ? publishSummary : undefined}>
        <div className="retained-session" hidden={!visible} inert={!visible || undefined} data-session-paused={active && paused || undefined}>{children}</div>
      </PanelSummaryContext.Provider>
    </PanelViewContext.Provider>
  </SessionVisibility.Provider>;
}
