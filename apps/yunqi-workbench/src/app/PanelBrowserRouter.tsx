import { useLayoutEffect, useRef, useState, type PropsWithChildren } from 'react';
import { UNSAFE_createBrowserHistory, unstable_HistoryRouter as HistoryRouter } from 'react-router-dom';
import { useMotionInFlightObserver, useMotionLevel } from '../providers/MotionProvider';
import { slideRouteDirection, slideFade } from './navigation-transition';
import { getPanelRoute } from './routes';

/** A POP must capture the outgoing DOM before React Router renders the incoming location.
 * Subscribe to the same browser history as BrowserRouter, keeping its keys, state and URL intact. */
export function PanelBrowserRouter({ children }: PropsWithChildren) {
  const level = useMotionLevel();
  const observeInFlight = useMotionInFlightObserver();
  const motion = useRef(level);
  useLayoutEffect(() => { motion.current = level; }, [level]);
  const [history] = useState(() => {
    const browser = UNSAFE_createBrowserHistory({ v5Compat: true });
    const subscribe = browser.listen.bind(browser);
    browser.listen = listener => {
      let previous = browser.location;
      let revision = 0;
      let nativeVisual = false;
      const onPop = (event: PopStateEvent) => { nativeVisual = event.hasUAVisualTransition; };
      window.addEventListener('popstate', onPop, true);
      const unsubscribe = subscribe(change => {
        const from = getPanelRoute(previous.pathname).id;
        const to = getPanelRoute(change.location.pathname).id;
        previous = change.location;
        const request = ++revision;
        const direction = slideRouteDirection(from, to);
        if (change.action === 'POP' && !nativeVisual && direction) {
          slideFade(() => { if (request === revision) listener(change); }, motion.current,
            direction,
            { onStart: observeInFlight });
        } else {
          listener(change);
        }
      });
      return () => {
        ++revision;
        unsubscribe();
        window.removeEventListener('popstate', onPop, true);
      };
    };
    return browser;
  });
  return <HistoryRouter history={history} useTransitions={false}>{children}</HistoryRouter>;
}
