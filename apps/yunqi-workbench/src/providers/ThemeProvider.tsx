import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useMotionLevel } from './MotionProvider';
import { flushSync } from 'react-dom';

type Theme = 'light' | 'dark';
const FRAME_FALLBACK_MS = 16;

interface ThemeContextValue {
  readonly theme: Theme;
  readonly toggleTheme: (button: HTMLButtonElement) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

interface ThemeProviderProps {
  readonly children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const motion = useMotionLevel();
  const [theme, setTheme] = useState<Theme>('light');
  const rootRef = useRef<HTMLDivElement>(null);
  const reveal = useRef<ViewTransition | undefined>(undefined);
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
    html.style.removeProperty('--theme-circle-origin');
    html.style.removeProperty('--theme-circle-radius');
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
      toggleTheme: (button) => {
        const root = rootRef.current;
        if (!root || reveal.current) return;
        const next = theme === 'light' ? 'dark' : 'light';
        const commit = () => {
          // The native snapshot callback may run after the provider unmounts.
          if (rootRef.current !== root) return;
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
        html.style.setProperty('--theme-circle-origin', `${x}px ${y}px`);
        html.style.setProperty('--theme-circle-radius', `${radius}px`);
        html.dataset.viewTransition = 'theme';
        html.dataset.themeReveal = next;
        try {
          const transition = document.startViewTransition(commit);
          reveal.current = transition;
          // Navigation may supersede a screenshot. Its own scope must survive this cleanup.
          void transition.ready.catch(() => {});
          const release = () => { if (reveal.current === transition) clearReveal(); };
          void transition.finished.then(release, release);
        } catch {
          clearReveal();
          commit();
        }
      },
    }),
    [theme, motion],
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
