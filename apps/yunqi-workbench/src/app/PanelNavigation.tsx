import { useCallback, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { UNSAFE_NavigationContext, parsePath, useLocation, useNavigationType, type To } from 'react-router-dom';
import { syncScrollHeader } from '../lib/scroll-header';
import { restoreScrollTabs } from '../lib/scroll-tabs';
import { skipActiveOutgoingViewTransition } from '../lib/outgoing-view-transition';
import { useMotionInFlightObserver, useMotionLevel } from '../providers/MotionProvider';
import { slideRouteDirection, slideFade, updateWithViewTransition } from './navigation-transition';
import { getPanelRoute, navigationItems } from './routes';

interface FocusEntry {
  readonly element: WeakRef<HTMLElement>;
  readonly returnKey: string | null;
  readonly remounted?: { readonly tag: string; readonly href: string | null; readonly label: string | null; readonly text: string | null };
}

interface Visit {
  readonly pathname: string;
  readonly parentKey?: string;
  readonly scrollTop: number;
  readonly tabsHidden?: boolean;
  readonly anchor?: { readonly element: WeakRef<HTMLElement>; readonly offset: number };
  readonly session?: WeakRef<HTMLElement>;
  readonly focus?: FocusEntry;
}

interface Arrival {
  readonly pathname: string;
  readonly parentKey?: string;
  readonly restore?: Visit;
}

const focusable = 'a[href], button, input, select, textarea, summary, [tabindex]';
const mainContent = () => document.getElementById('workbench-content');

// A closed <details> still renders its first direct <summary> and that summary’s
// descendants. Reading geometry anywhere else inside it forces Chromium to lay
// out skipped content. The ancestor selector also handles nested disclosures.
const visible = (element: HTMLElement) => element.isConnected &&
  !element.closest('[hidden], [inert], details:not([open]) > :not(summary:first-of-type)');

function rememberFocus(main: HTMLElement, previous?: HTMLElement): FocusEntry | undefined {
  const active = document.activeElement;
  const element = active instanceof HTMLElement && main.contains(active) ? active : previous;
  if (!element || element === main || !main.contains(element) || !visible(element)) return;
  const session = element.closest('.retained-session');
  return {
    element: new WeakRef(element), returnKey: element.getAttribute('data-return-focus'),
    // Retained controls survive tab switches. Never copy answer or birth
    // content into navigation history after its owning session is destroyed.
    remounted: session ? undefined : { tag: element.tagName, href: element.getAttribute('href'),
      label: element.getAttribute('aria-label'), text: element.textContent },
  };
}

function findFocus(main: HTMLElement, entry: FocusEntry): HTMLElement | undefined {
  const original = entry.element.deref();
  if (original && visible(original) && main.contains(original)) return original;
  if (entry.returnKey) return [...main.querySelectorAll<HTMLElement>('[data-return-focus]')].find(element =>
    element.getAttribute('data-return-focus') === entry.returnKey && visible(element));
  const match = entry.remounted;
  if (!match) return;
  return [...main.querySelectorAll<HTMLElement>(focusable)].find(element => element.tagName === match.tag &&
    element.getAttribute('href') === match.href && element.getAttribute('aria-label') === match.label &&
    element.textContent === match.text && visible(element));
}

// Use a reading landmark close to the top edge. Weak references leave removed
// session content collectible and keep a resized window on the same passage.
function shellTop(main: HTMLElement) {
  return (main.closest('.panel-shell') ?? main).getBoundingClientRect().top;
}

function readingAnchor(main: HTMLElement, content: HTMLElement): Visit['anchor'] {
  const viewport = main.getBoundingClientRect();
  const shell = shellTop(main);
  const coveredTop = Number.parseFloat(getComputedStyle(main).scrollPaddingBlockStart) || 0;
  const readingTop = viewport.top + coveredTop;
  let nearest = Infinity;
  let anchor: Visit['anchor'];
  for (const element of content.querySelectorAll<HTMLElement>('h2, h3, h4, summary, blockquote, [role="radio"]')) {
    if (!visible(element)) continue;
    const bounds = element.getBoundingClientRect();
    if (bounds.height <= 1 || bounds.bottom <= readingTop || bounds.top >= viewport.bottom) continue;
    const distance = Math.abs(bounds.top - readingTop);
    if (distance < nearest) {
      nearest = distance;
      anchor = { element: new WeakRef(element), offset: bounds.top - shell };
    }
  }
  return anchor;
}

/** All Link/NavLink/Navigate/useNavigate calls pass through the router's
 * navigator here. The locked router exposes this context; no page starts a
 * transition or owns navigation restoration. BrowserRouter disables React's
 * deferred navigation so M1-a's flushSync commits inside the snapshot callback. */
export function PanelNavigation({ children }: { readonly children: ReactNode }) {
  const navigation = useContext(UNSAFE_NavigationContext);
  const location = useLocation();
  const action = useNavigationType();
  const level = useMotionLevel();
  const observeInFlight = useMotionInFlightObserver();
  const visits = useRef(new Map<string, Visit>());
  const segments = useRef(new Map<string, Visit>());
  const lastFocus = useRef<WeakRef<HTMLElement> | undefined>(undefined);
  const request = useRef(0);
  const previous = useRef(location);
  const arrival = useRef<Arrival | undefined>(undefined);

  function ancestor(key: string | undefined, pathname: string): [string, Visit] | undefined {
    while (key !== undefined) {
      const visit = visits.current.get(key);
      if (!visit) break;
      if (visit.pathname === pathname) return [key, visit];
      key = visit.parentKey;
    }
  }

  const recordVisit = useCallback(() => {
    const location = previous.current;
    const from = getPanelRoute(location.pathname, location.state);
    const main = mainContent();
    const session = main?.querySelector<HTMLElement>('.retained-session:not([hidden])');
    // Leaving a waiting screen must preserve the last visit to the actual form.
    if (!session && main?.querySelector('[data-session-paused]')) return;
    const scrollTop = main?.scrollTop ?? 0;
    const visit: Visit = {
      pathname: location.pathname, parentKey: visits.current.get(location.key)?.parentKey,
      scrollTop,
      tabsHidden: main?.parentElement?.hasAttribute('data-tabs-hidden'),
      anchor: main && scrollTop > 0 && from.kind === 'segment' ? readingAnchor(main, session ?? main) : undefined,
      focus: main ? rememberFocus(main, lastFocus.current?.deref()) : undefined,
      session: session ? new WeakRef(session) : undefined,
    };
    visits.current.set(location.key, visit);
    if (from.kind === 'segment') segments.current.set(from.id, visit);
  }, []);

  const navigator = useMemo<typeof navigation.navigator>(() => {
    function change(method: 'push' | 'replace', to: To, state?: unknown, options?: Parameters<typeof navigation.navigator.push>[2]) {
      const pathname = (typeof to === 'string' ? parsePath(to).pathname : to.pathname) ?? location.pathname;
      const attempt = ++request.current;
      const from = getPanelRoute(location.pathname, location.state);
      const target = getPanelRoute(pathname, state);
      // Root/default-year redirects and in-area year edits retain their focus
      // and do not start a second transition from a React lifecycle callback.
      if (from.id === target.id) {
        arrival.current = undefined;
        navigation.navigator[method](to, state, options);
        return;
      }
      recordVisit();
      const returning = from.kind === 'drilldown' && pathname === from.backTo;
      const origin = returning ? ancestor(visits.current.get(location.key)?.parentKey, pathname) : undefined;
      const parent = target.kind === 'drilldown' ? ancestor(location.key, target.backTo) : undefined;
      arrival.current = { pathname, parentKey: parent?.[0], restore: origin?.[1] ??
        (from.kind === 'segment' && target.kind === 'segment' ? segments.current.get(target.id) : undefined) };

      const fromIndex = navigationItems.findIndex(item => item.to === from.id);
      const toIndex = navigationItems.findIndex(item => item.to === target.id);
      const direction = returning || (fromIndex >= 0 && toIndex >= 0 && toIndex < fromIndex) ? 'backward' : 'forward';
      const commit = () => { if (attempt === request.current) navigation.navigator[method](to, state, options); };
      const slideDirection = slideRouteDirection(from.id, target.id);
      if (slideDirection) {
        slideFade(commit, level, slideDirection, { onStart: observeInFlight });
        return;
      }
      document.documentElement.dataset.navigationDirection = direction;
      document.documentElement.dataset.viewTransition = level === 'full' && typeof document.startViewTransition === 'function' ? 'navigation' : 'navigation-fallback';
      updateWithViewTransition(commit, level, {
        onStart: observeInFlight,
      });
    }
    return { ...navigation.navigator,
      push: (to, state, options) => change('push', to, state, options),
      replace: (to, state, options) => change('replace', to, state, options),
      go: delta => {
        ++request.current;
        arrival.current = undefined;
        recordVisit();
        navigation.navigator.go(delta);
      },
    };
  }, [navigation, location, level, observeInFlight, recordVisit]);

  useLayoutEffect(() => {
    const from = getPanelRoute(previous.current.pathname, previous.current.state);
    const target = getPanelRoute(location.pathname, location.state);
    const pending = arrival.current?.pathname === location.pathname ? arrival.current : undefined;
    const returningFromBirthReader = from.id === 'birth-classics' && target.id === '/yunqi/birth' &&
      (action !== 'POP' || visits.current.get(previous.current.key)?.parentKey === location.key);
    // Native history back uses the original location key, so it shares the
    // same in-memory restoration record as the explicit return action.
    const restore = pending?.restore ?? (from.kind === 'drilldown' && location.pathname === from.backTo
      ? visits.current.get(location.key) : from.kind === 'segment' && target.kind === 'segment' ? segments.current.get(target.id) : undefined);
    if (!visits.current.has(location.key)) visits.current.set(location.key, {
      pathname: location.pathname, parentKey: pending?.parentKey ??
        (from.id === target.id ? visits.current.get(previous.current.key)?.parentKey : undefined),
      scrollTop: 0,
    });
    if (action === 'POP' && previous.current.key !== location.key) {
      ++request.current;
      // Same-area history (for example another year) skips the restoration
      // below, but its old theme picture must still end before the next paint.
      skipActiveOutgoingViewTransition();
    }
    previous.current = location;
    if (pending || action === 'POP') arrival.current = undefined;
    if (from.id === target.id) return;
    const main = mainContent();
    if (!main) return;
    lastFocus.current = undefined;
    const resumingTab = target.kind === 'segment' && from.kind === 'segment';
    const resumeQuestion = () => resumingTab && target.id === '/yunqi/constitution'
      ? [...main.querySelectorAll<HTMLElement>('[data-resume-question]')].find(visible) : undefined;
    const savedSession = restore?.session?.deref();
    const pausedSession = savedSession?.hasAttribute('data-session-paused') ? savedSession : undefined;
    // The birth page resolves its visit's opener in its layout effect. Its parent
    // history entry may have acquired a different focus before browser Forward.
    const active = document.activeElement;
    const readerOpener = returningFromBirthReader && active instanceof HTMLAnchorElement && active.closest('.birth-excerpts') ? active : undefined;
    if (!restore || (restore.session && !pausedSession && (!savedSession || !visible(savedSession)))) {
      syncScrollHeader(main, 0);
      main.scrollTop = 0;
      restoreScrollTabs(main, 0, false);
      (readerOpener ?? resumeQuestion() ?? main).focus({ preventScroll: true });
      readerOpener?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
      return;
    }
    if (pausedSession) main.focus({ preventScroll: true });

    function restoreView(reconcileAnchor = false) {
      // A failed replacement reveals this exact form. A successful one removes it.
      if (pausedSession && !visible(pausedSession)) return !pausedSession.isConnected;
      if (pausedSession && document.activeElement !== main && document.activeElement !== document.body &&
          !pausedSession.contains(document.activeElement)) return true;
      // Restore the recorded offset immediately. Read the landmark once, after
      // the destination has published its header/footer and the glass layout.
      const anchor = reconcileAnchor && restore!.anchor?.element.deref();
      const top = anchor && visible(anchor) ? main!.scrollTop + anchor.getBoundingClientRect().top -
        shellTop(main!) - restore!.anchor!.offset : restore!.scrollTop;
      syncScrollHeader(main!, top);
      main!.scrollTop = top;
      restoreScrollTabs(main!, top, restore!.tabsHidden ?? false);
      const question = resumeQuestion();
      const savedFocus = readerOpener ?? (restore!.focus && findFocus(main!, restore!.focus));
      // An explicit return target can remount after its data arrives, even in a
      // retained session (for example the optional birth-time input).
      if (restore!.focus?.returnKey && !savedFocus) {
        if (!main!.contains(document.activeElement)) main!.focus({ preventScroll: true });
        return false;
      }
      // A clinician can also be reading a disclosure or using a toolbar in
      // this tab. Resume numeric answering only when returning to the question.
      const outsideQuestion = savedFocus && !savedFocus.closest('.constitution-question-screen') && savedFocus !== main;
      const entry = question && !outsideQuestion ? question : savedFocus ??
        (restore!.session || !restore!.focus ? main! : undefined);
      // A remounted page can assign its default field between the layout commit
      // and our geometry reconciliation. Keep it when no control was recorded.
      if (entry && entry !== main) {
        if (entry !== document.activeElement) entry.focus({ preventScroll: true });
      } else if (!main!.contains(document.activeElement)) {
        main!.focus({ preventScroll: true });
      }
      if (entry && (entry === question || entry === readerOpener)) entry.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
      if (restore!.session && !reconcileAnchor) return entry !== undefined;
      const actual = main!.scrollTop;
      syncScrollHeader(main!, actual);
      restoreScrollTabs(main!, actual, restore!.tabsHidden ?? false);
      return entry !== undefined && (restore!.session !== undefined || Math.abs(actual - top) <= 2);
    }
    if (restoreView()) {
      // PanelView publishes the destination's navigation/footer slots in its own
      // layout effect. Reconcile their final geometry before the incoming snapshot.
      let active = true;
      queueMicrotask(() => { if (active) restoreView(true); });
      return () => { active = false; };
    }
    // Data may arrive after the route commits. Retry on content changes,
    // never on animation completion, and discard the observer on navigation.
    const observer = new MutationObserver(() => { if (restoreView(true)) observer.disconnect(); });
    observer.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    const cancel = (event: Event) => {
      if (pausedSession?.hasAttribute('data-session-paused') && event.target instanceof Node && main.contains(event.target)) return;
      observer.disconnect();
    };
    const events = ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const;
    for (const name of events) document.addEventListener(name, cancel, { passive: true, capture: true });
    return () => {
      observer.disconnect();
      for (const name of events) document.removeEventListener(name, cancel, true);
    };
  }, [location, action]);

  useLayoutEffect(() => {
    const main = mainContent();
    function track(event: FocusEvent) {
      if (event.target instanceof HTMLElement) lastFocus.current = new WeakRef(event.target);
    }
    function onHistory() {
      ++request.current;
      arrival.current = undefined;
      recordVisit();
    }
    main?.addEventListener('focusin', track);
    window.addEventListener('popstate', onHistory, true);
    return () => {
      main?.removeEventListener('focusin', track);
      window.removeEventListener('popstate', onHistory, true);
    };
  }, [recordVisit]);

  return <UNSAFE_NavigationContext.Provider value={{ ...navigation, navigator }}>{children}</UNSAFE_NavigationContext.Provider>;
}
