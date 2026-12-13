import { useLayoutEffect, useRef, useState, type PropsWithChildren } from 'react';
import { UNSAFE_createBrowserHistory, unstable_HistoryRouter as HistoryRouter } from 'react-router-dom';
import { useMotionInFlightObserver, useMotionLevel } from '../providers/MotionProvider';
import { transitionPanelRoute } from './navigation-transition';
import { PanelVisitIndexes, trackPanelHistory } from './panel-visit-history';
import { getPanelRoute } from './routes';

/** A POP must capture the outgoing DOM before React Router renders the incoming location.
 * Subscribe to the same browser history as BrowserRouter, keeping its keys, state and URL intact. */
export function PanelBrowserRouter({ children }: PropsWithChildren) {
  const level = useMotionLevel();
  const observeInFlight = useMotionInFlightObserver();
  const motion = useRef(level);
  useLayoutEffect(() => { motion.current = level; }, [level]);
  const [indexes] = useState(() => new Set<Pick<Map<string, unknown>, 'delete'>>());
  const [history] = useState(() => {
    const browser = UNSAFE_createBrowserHistory({ v5Compat: true });
    const subscribe = browser.listen.bind(browser);
    browser.listen = listener => {
      let previous = browser.location;
      const entries = trackPanelHistory(previous.key, indexes);
      let revision = 0;
      let nativeVisual = false;
      const onPop = (event: PopStateEvent) => { nativeVisual = event.hasUAVisualTransition; };
      window.addEventListener('popstate', onPop, true);
      const unsubscribe = subscribe(change => {
        entries.change(change.location.key, change.action);
        const from = getPanelRoute(previous.pathname).id;
        const to = getPanelRoute(change.location.pathname).id;
        previous = change.location;
        const request = ++revision;
        const commit = () => { if (request === revision) listener(change); };
        if (change.action === 'POP' && !nativeVisual &&
            transitionPanelRoute(from, to, commit, motion.current, { onStart: observeInFlight })) return;
        commit();
      });
      return () => {
        ++revision;
        entries.stop();
        unsubscribe();
        window.removeEventListener('popstate', onPop, true);
      };
    };
    return browser;
  });
  return <PanelVisitIndexes.Provider value={indexes}>
    <HistoryRouter history={history} useTransitions={false}>{children}</HistoryRouter>
  </PanelVisitIndexes.Provider>;
}
