import { useCallback, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { UNSAFE_NavigationContext, parsePath, useLocation, useNavigationType, type To } from 'react-router-dom';
import { PANEL_BEFORE_LEAVE_EVENT, syncScrollHeader } from '../lib/scroll-header';
import { restoreScrollTabs } from '../lib/scroll-tabs';
import { skipActiveOutgoingViewTransition } from '../lib/outgoing-view-transition';
import { useMotionInFlightObserver, useMotionLevel } from '../providers/MotionProvider';
import { transitionPanelRoute, updateWithViewTransition } from './navigation-transition';
import { usePanelVisits } from './panel-visit-history';
import { stopSharedAxisTransition } from './shared-axis-transition';
import { getPanelRoute, navigationItems } from './routes';

interface FocusEntry {
  readonly scope: 'content' | 'actions';
  readonly element: WeakRef<HTMLElement>;
  readonly returnKey: string | null;
  readonly remounted?: { readonly tag: string; readonly href: string | null; readonly label: string | null; readonly text: string | null };
}

interface Visit {
  readonly key: string;
  readonly pathname: string;
  readonly parent?: Visit;
  snapshot: ReadingSnapshot;
}

interface ReadingSnapshot {
  readonly scrollTop: number;
  readonly tabsHidden?: boolean;
  readonly footerHidden?: boolean;
  readonly anchor?: { readonly element: WeakRef<HTMLElement>; readonly offset: number };
  readonly session?: WeakRef<HTMLElement>;
  readonly focus?: FocusEntry;
}

interface Arrival {
  readonly pathname: string;
  readonly parent?: Visit;
  readonly restore?: ReadingSnapshot;
}

// A surviving forward entry can still need its original parent after the
// browser has replaced or evicted the parent's own history entry.
function ancestor(visit: Visit | undefined, pathname: string): Visit | undefined {
  while (visit && visit.pathname !== pathname) visit = visit.parent;
  return visit;
}

const focusable = 'a[href], button, input, select, textarea, summary, [tabindex]';
const mainContent = () => document.getElementById('workbench-content');

// A closed <details> still renders its first direct <summary> and that summary’s
// descendants. Reading geometry anywhere else inside it forces Chromium to lay
// out skipped content. The ancestor selector also handles nested disclosures.
const visible = (element: HTMLElement) => element.isConnected &&
  !element.closest('[hidden], [inert], details:not([open]) > :not(summary:first-of-type)');

function pinnedActions(main: HTMLElement) {
  return main.parentElement?.querySelector<HTMLElement>(':scope > .panel-shell__actions');
}

function focusScope(main: HTMLElement, element: HTMLElement): FocusEntry['scope'] | undefined {
  if (main.contains(element)) return 'content';
  if (pinnedActions(main)?.contains(element)) return 'actions';
}

function rememberFocus(main: HTMLElement, previous?: HTMLElement): FocusEntry | undefined {
  const active = document.activeElement;
  const element = active instanceof HTMLElement && focusScope(main, active) ? active : previous;
  const scope = element && focusScope(main, element);
  if (!element || element === main || !scope || !visible(element)) return;
  const session = element.closest('.retained-session');
  return {
    scope, element: new WeakRef(element), returnKey: element.getAttribute('data-return-focus'),
    // Retained controls survive tab switches. Never copy answer or birth
    // content into navigation history after its owning session is destroyed.
    remounted: session ? undefined : { tag: element.tagName, href: element.getAttribute('href'),
      label: element.getAttribute('aria-label'), text: element.textContent },
  };
}

function findFocus(main: HTMLElement, entry: FocusEntry): HTMLElement | undefined {
  const root = entry.scope === 'actions' ? pinnedActions(main) : main;
  if (!root) return;
  const original = entry.element.deref();
  if (original && visible(original) && root.contains(original)) return original;
  if (entry.returnKey) return [...root.querySelectorAll<HTMLElement>('[data-return-focus]')].find(element =>
    element.getAttribute('data-return-focus') === entry.returnKey && visible(element));
  const match = entry.remounted;
  if (!match) return;
  return [...root.querySelectorAll<HTMLElement>(focusable)].find(element => element.tagName === match.tag &&
    element.getAttribute('href') === match.href && element.getAttribute('aria-label') === match.label &&
    element.textContent === match.text && visible(element));
}

// Use a reading landmark close to the top edge. Weak references leave removed
// session content collectible and keep a resized window on the same passage.
function shellTop(main: HTMLElement) {
  return (main.closest('.panel-shell') ?? main).getBoundingClientRect().top;
}

function readingAnchor(main: HTMLElement, content: HTMLElement): ReadingSnapshot['anchor'] {
  const viewport = main.getBoundingClientRect();
  const shell = shellTop(main);
  const coveredTop = Number.parseFloat(getComputedStyle(main).scrollPaddingBlockStart) || 0;
  const readingTop = viewport.top + coveredTop;
  let nearest = Infinity;
  let anchor: ReadingSnapshot['anchor'];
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
  const visits = usePanelVisits<Visit>();
  const segments = useRef(new Map<string, ReadingSnapshot>());
  const lastFocus = useRef<WeakRef<HTMLElement> | undefined>(undefined);
  const request = useRef(0);
  const previous = useRef(location);
  const currentVisit = useRef<Visit>({ key: location.key, pathname: location.pathname, snapshot: { scrollTop: 0 } });
  const arrival = useRef<Arrival | undefined>(undefined);
  useLayoutEffect(() => stopSharedAxisTransition, [level]);

  const recordVisit = useCallback(() => {
    const location = previous.current;
    const from = getPanelRoute(location.pathname, location.state);
    const main = mainContent();
    const session = main?.querySelector<HTMLElement>('.retained-session:not([hidden])');
    // Leaving a waiting screen must preserve the last visit to the actual form.
    if (!session && main?.querySelector('[data-session-paused]')) return;
    // Snapshot the reader while its scroll clearance still contributes to layout.
    main?.dispatchEvent(new Event(PANEL_BEFORE_LEAVE_EVENT));
    const scrollTop = main?.scrollTop ?? 0;
    const snapshot: ReadingSnapshot = {
      scrollTop,
      tabsHidden: main?.parentElement?.hasAttribute('data-tabs-hidden'),
      footerHidden: main?.parentElement?.hasAttribute('data-footer-hidden'),
      anchor: main && scrollTop > 0 && from.kind === 'segment' ? readingAnchor(main, session ?? main) : undefined,
      focus: main ? rememberFocus(main, lastFocus.current?.deref()) : undefined,
      session: session ? new WeakRef(session) : undefined,
    };
    currentVisit.current.snapshot = snapshot;
    if (from.kind === 'segment') segments.current.set(from.id, snapshot);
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
      const origin = returning ? ancestor(currentVisit.current.parent, pathname) : undefined;
      const parent = target.kind === 'drilldown' ? ancestor(currentVisit.current, target.backTo) : undefined;
      arrival.current = { pathname, parent, restore: origin?.snapshot ??
        (from.kind === 'segment' && target.kind === 'segment' ? segments.current.get(target.id) : undefined) };

      const fromIndex = navigationItems.findIndex(item => item.to === from.id);
      const toIndex = navigationItems.findIndex(item => item.to === target.id);
      const direction = returning || (fromIndex >= 0 && toIndex >= 0 && toIndex < fromIndex) ? 'backward' : 'forward';
      const commit = () => { if (attempt === request.current) navigation.navigator[method](to, state, options); };
      if (transitionPanelRoute(from.id, target.id, commit, level, { onStart: observeInFlight })) return;
      updateWithViewTransition(() => {
        if (attempt !== request.current) return;
        // Capture the old surface before changing inherited navigation styles.
        document.documentElement.dataset.navigationDirection = direction;
        document.documentElement.dataset.viewTransition = level === 'full' && typeof document.startViewTransition === 'function' ? 'navigation' : 'navigation-fallback';
        commit();
      }, level, {
        scope: 'navigation',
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
      (action !== 'POP' || currentVisit.current.parent?.key === location.key);
    // Native history back uses the original location key, so it shares the
    // same in-memory restoration record as the explicit return action.
    const existing = visits.current.get(location.key);
    const restore = pending?.restore ?? (from.kind === 'drilldown' && location.pathname === from.backTo
      ? existing?.snapshot : from.kind === 'segment' && target.kind === 'segment'
        ? (action === 'POP' ? existing?.snapshot : undefined) ?? segments.current.get(target.id) : undefined);
    currentVisit.current = existing ?? {
      key: location.key, pathname: location.pathname,
      parent: pending?.parent ?? (from.id === target.id ? currentVisit.current.parent : undefined),
      snapshot: { scrollTop: 0 },
    };
    if (!existing) visits.current.set(location.key, currentVisit.current);
    if (previous.current.key !== location.key) {
      if (action === 'POP') ++request.current;
      // Every committed visit ends prior playback, including an asynchronous
      // same-area replace. The outgoing owner keeps a picture that is still
      // preparing this very commit, so the new navigation can mount and play.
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
    const footerOptions = { footerHidden: restore.footerHidden };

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
      syncScrollHeader(main!, top, footerOptions);
      main!.scrollTop = top;
      restoreScrollTabs(main!, top, restore!.tabsHidden ?? false);
      const question = resumeQuestion();
      const savedFocus = readerOpener ?? (restore!.focus && findFocus(main!, restore!.focus));
      // Explicit targets and pinned actions can remount after data or the
      // destination's PanelView has published its shell slot.
      if ((restore!.focus?.returnKey || restore!.focus?.scope === 'actions') && !savedFocus) {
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
      syncScrollHeader(main!, actual, footerOptions);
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
    const observed = restore.focus?.scope === 'actions' ? main.parentElement ?? main : main;
    observer.observe(observed, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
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
    const root = main?.parentElement ?? main;
    function track(event: FocusEvent) {
      if (main && event.target instanceof HTMLElement && focusScope(main, event.target) && visible(event.target)) {
        lastFocus.current = new WeakRef(event.target);
      }
    }
    function onHistory() {
      ++request.current;
      arrival.current = undefined;
      recordVisit();
    }
    root?.addEventListener('focusin', track);
    window.addEventListener('popstate', onHistory, true);
    return () => {
      root?.removeEventListener('focusin', track);
      window.removeEventListener('popstate', onHistory, true);
    };
  }, [recordVisit]);

  return <UNSAFE_NavigationContext.Provider value={{ ...navigation, navigator }}>{children}</UNSAFE_NavigationContext.Provider>;
}
