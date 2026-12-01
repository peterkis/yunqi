import { startOutgoingViewTransition, type OutgoingViewTransition } from '../lib/outgoing-view-transition';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { useMotionInFlightObserver, useMotionLevel } from './MotionProvider';
import { observeTransitionPlayback } from '../lib/in-flight-motion-probe';
import { flushSync } from 'react-dom';

type Theme = 'light' | 'dark';
const FRAME_FALLBACK_MS = 16;

interface ThemeContextValue {
  readonly theme: Theme;
  readonly toggleTheme: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

interface ThemeProviderProps {
  readonly children: ReactNode;
}

// The old light picture needs a growing circular hole to reveal the live dark
// page below it. Two matching SVG arcs keep the clip interpolable at radius zero.
function outsideCircle(x: number, y: number, radius: number) {
  const viewport = `M0 0 H${innerWidth} V${innerHeight} H0 Z`;
  const arc = `a${radius} ${radius} 0 1 0`;
  const hole = `M${x - radius} ${y} ${arc} ${2 * radius} 0 ${arc} ${-2 * radius} 0 Z`;
  return `path(evenodd, "${viewport} ${hole}")`;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const motion = useMotionLevel();
  const observeInFlight = useMotionInFlightObserver();
  const [theme, setTheme] = useState<Theme>('light');
  const rootRef = useRef<HTMLDivElement>(null);
  const requested = useRef<{ theme: Theme }>({ theme: 'light' });
  const reveal = useRef<OutgoingViewTransition | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function cancelCleanup() {
    if (frame.current !== undefined) window.cancelAnimationFrame(frame.current);
    clearTimeout(timer.current);
  }
  function clearReveal() {
    reveal.current = undefined;
    const html = document.documentElement;
    if (html.dataset.viewTransition === 'theme') delete html.dataset.viewTransition;
    delete html.dataset.themeReveal;
  }
  useEffect(() => () => {
    cancelCleanup();
    if (reveal.current) {
      reveal.current.skipTransition();
      clearReveal();
    }
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      toggleTheme: (event) => {
        const root = rootRef.current;
        if (!root) return;
        const button = event.currentTarget;
        // Every activation changes the latest requested theme, including rapid reversals.
        const next: Theme = requested.current.theme === 'light' ? 'dark' : 'light';
        const request = { theme: next };
        requested.current = request;
        if (reveal.current) {
          reveal.current.skipTransition();
          clearReveal();
        }
        const commit = (prepare?: () => void) => {
          // A superseded activation or unmounted provider must not commit late.
          if (rootRef.current !== root || requested.current !== request) return;
          prepare?.();
          cancelCleanup();
          root.setAttribute('data-theme-switching', '');
          flushSync(() => setTheme(next));
          const removeMarker = () => root.removeAttribute('data-theme-switching');
          if (typeof window.requestAnimationFrame === 'function') {
            frame.current = window.requestAnimationFrame(() => {
              frame.current = window.requestAnimationFrame(removeMarker);
            });
          } else {
            timer.current = setTimeout(() => {
              timer.current = setTimeout(removeMarker, FRAME_FALLBACK_MS);
            }, FRAME_FALLBACK_MS);
          }
        };
        if (root.dataset.theme === next) return;
        if (motion !== 'full' || !document.startViewTransition ||
            window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          commit();
          return;
        }

        const box = button.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
        const html = document.documentElement;
        const circle = (size: number) => `circle(${size}px at ${x}px ${y}px)`;
        const probe = observeInFlight?.();
        try {
          const transition = startOutgoingViewTransition(() => commit(() => {
            html.dataset.viewTransition = 'theme';
            html.dataset.themeReveal = next;
          }), { scope: 'theme', variables: {
            '--theme-circle-from': next === 'dark' ? outsideCircle(x, y, 0) : circle(radius),
            '--theme-circle-to': next === 'dark' ? outsideCircle(x, y, radius) : circle(0),
          } });
          observeTransitionPlayback(transition, probe);
          reveal.current = transition;
          // Navigation may supersede a screenshot. Its own scope must survive this cleanup.
          const release = () => { if (reveal.current === transition) clearReveal(); };
          void transition.finished.then(release, release);
        } catch {
          probe?.cancel();
          clearReveal();
          commit();
        }
      },
    }),
    [theme, motion, observeInFlight],
  );

  return (
    <ThemeContext.Provider value={value}>
      <div ref={rootRef} className="theme-root" data-theme={theme} data-motion={motion}>
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);

  if (!value) {
    throw new Error('useTheme must be used within ThemeProvider');
  }

  return value;
}
