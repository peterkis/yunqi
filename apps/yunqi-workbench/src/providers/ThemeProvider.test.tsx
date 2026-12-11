import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, useTheme } from './ThemeProvider';
import { MotionProvider } from './MotionProvider';
import * as outgoing from '../lib/outgoing-view-transition';
import * as visuals from '../lib/outgoing-visual';

function ThemeControl() {
  const { theme, toggleTheme } = useTheme();

  return (
    <button type="button" aria-pressed={theme === 'dark'} onClick={toggleTheme}>
      切换至{theme === 'light' ? '深色' : '浅色'}主题
    </button>
  );
}

describe('ThemeProvider', () => {
  it('applies the design token theme to the existing data-theme wrapper', async () => {
    const user = userEvent.setup();
    const style = document.createElement('style');
    style.textContent = readFileSync('src/styles/tokens.css', 'utf8');
    document.head.append(style);
    try {
      const { container } = render(<ThemeProvider><ThemeControl /></ThemeProvider>);
      const wrapper = container.firstElementChild!;
      expect(getComputedStyle(wrapper).getPropertyValue('--surface-page').trim()).toBe('#fbfaf7');
      expect(getComputedStyle(wrapper).getPropertyValue('--accent').trim()).toBe('#2e5b4f');

      await user.click(screen.getByRole('button', { name: '切换至深色主题' }));
      expect(getComputedStyle(wrapper).getPropertyValue('--surface-page').trim()).toBe('#151816');
      expect(getComputedStyle(wrapper).getPropertyValue('--accent').trim()).toBe('#7fb3a2');

      await user.click(screen.getByRole('button', { name: '切换至浅色主题' }));
      expect(getComputedStyle(wrapper).getPropertyValue('--surface-page').trim()).toBe('#fbfaf7');
    } finally {
      style.remove();
    }
  });

  it('keeps the UA color scheme aligned with the explicit theme', () => {
    const stylesheet = readFileSync(
      'src/styles/global.css',
      'utf8',
    );
    const rootDeclarations = stylesheet.match(/:root\s*\{([^}]*)\}/s)?.[1];
    const darkThemeDeclarations = stylesheet.match(
      /\.theme-root\[data-theme="dark"\]\s*\{([^}]*)\}/s,
    )?.[1];

    expect(rootDeclarations).toContain('color-scheme: light;');
    expect(rootDeclarations).not.toContain('color-scheme: light dark;');
    expect(darkThemeDeclarations).toContain('color-scheme: dark;');
  });

  it('starts in light mode and explicitly toggles to dark mode', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ThemeProvider>
        <ThemeControl />
      </ThemeProvider>,
    );

    const wrapper = container.firstElementChild;
    expect(wrapper).toHaveAttribute('data-theme', 'light');

    await user.click(
      screen.getByRole('button', { name: '切换至深色主题' }),
    );

    expect(wrapper).toHaveAttribute('data-theme', 'dark');
    expect(
      screen.getByRole('button', { name: '切换至浅色主题' }),
    ).toBeInTheDocument();
  });
});

describe('atomic theme switching', () => {
  const original = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  function frame() {
    act(() => {
      const callbacks = [...frames.values()]; frames.clear();
      for (const callback of callbacks) callback(0);
    });
  }
  function mount(level: string) {
    localStorage.setItem('yunqi-motion', level === 'missing-api' ? 'full' : level);
    sessionStorage.setItem('yunqi-motion-frame-rate', 'full');
    vi.stubGlobal('CSS', { supports: () => true });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++nextFrame, callback); return nextFrame;
    });
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => frames.delete(handle));
    let finish!: () => void;
    const finished = new Promise<void>(resolve => { finish = resolve; });
    const skipTransition = vi.fn(() => finish());
    const start = vi.spyOn(outgoing, 'startOutgoingViewTransition').mockImplementation((callback: () => void) => {
      callback();
      expect(document.documentElement).toHaveAttribute('data-view-transition', 'theme');
      return { ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), finished, skipTransition };
    });
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: level === 'missing-api' ? undefined : vi.fn() });
    const view = render(<MotionProvider><ThemeProvider><ThemeControl /></ThemeProvider></MotionProvider>);
    return { ...view, start, finish, skipTransition, root: view.container.firstElementChild! };
  }
  afterEach(() => {
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); frames.clear();
    localStorage.clear(); sessionStorage.clear();
    delete document.documentElement.dataset.viewTransition;
    delete document.documentElement.dataset.themeReveal;
    if (original) Object.defineProperty(document, 'startViewTransition', original);
    else Reflect.deleteProperty(document, 'startViewTransition');
  });

  it.each(['full', 'reduced', 'off', 'missing-api'])('commits colors together and removes suppression after two frames in %s', level => {
    const { root, start } = mount(level);
    fireEvent.click(screen.getByRole('button', { name: '切换至深色主题' }));
    expect(root).toHaveAttribute('data-theme', 'dark');
    expect(root).toHaveAttribute('data-theme-switching');
    expect(start).toHaveBeenCalledTimes(level === 'full' ? 1 : 0);
    frame(); expect(root).toHaveAttribute('data-theme-switching');
    frame(); expect(root).not.toHaveAttribute('data-theme-switching');
    expect(root).toHaveAttribute('data-theme', 'dark');
  });

  it('applies the cold theme immediately without waiting for a decorative picture', () => {
    const { root, start } = mount('full');
    vi.spyOn(visuals, 'outgoingStylesPrepared').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: '切换至深色主题' }));
    expect(root).toHaveAttribute('data-theme', 'dark');
    expect(start).not.toHaveBeenCalled();
  });

  it('reverses a reveal on the second activation and keeps the new reveal through old cleanup', async () => {
    const { root, start, skipTransition } = mount('full');
    const button = screen.getByRole('button');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    let finishReverse!: () => void;
    start.mockImplementationOnce(callback => {
      callback();
      return { ready: Promise.resolve(), updateCallbackDone: Promise.resolve(),
        finished: new Promise<void>(resolve => { finishReverse = resolve; }), skipTransition: vi.fn() };
    });
    await act(async () => { fireEvent.click(button); });
    expect(skipTransition).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledTimes(2);
    expect(root).toHaveAttribute('data-theme', 'light');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement).toHaveAttribute('data-theme-reveal', 'light');
    await act(async () => finishReverse());
    expect(document.documentElement).not.toHaveAttribute('data-theme-reveal');
  });

  it.each([
    ['path(evenodd, "M 0 0 H 400 V 640 H 0 Z M 268 26 C 268 5 285 -12 306 -12 C 327 -12 344 5 344 26 C 344 47 327 64 306 64 C 285 64 268 47 268 26 Z")', 38],
    ['circle(212.5px at 306px 26px)', 212.5],
  ])('starts a reversal at the eased radius of the visible picture: %s', async (clip, radius) => {
    const { start, skipTransition, root } = mount('full');
    const button = screen.getByRole('button');
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ left: 290, top: 10, width: 32, height: 32 } as DOMRect);
    start.mockImplementationOnce(callback => {
      callback();
      return { ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), finished: new Promise<void>(() => {}),
        currentClipPath: clip, skipTransition };
    });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(root).toHaveAttribute('data-theme', 'light');
    expect(start.mock.calls[1][1]?.retargetControl).toBe(button);
    expect(start.mock.calls[1][1]?.variables).toMatchObject({
      '--theme-circle-from': `circle(${radius}px at 306px 26px)`,
      '--theme-circle-to': 'circle(0px at 306px 26px)',
    });
    expect(Number.parseFloat(start.mock.calls[1][1]!.variables!['--theme-circle-duration'])).toBeCloseTo(
      600 * radius / Math.hypot(Math.max(306, innerWidth - 306), Math.max(26, innerHeight - 26)), 8);
    expect(skipTransition).toHaveBeenCalledOnce();
  });

  it('starts a full reveal when an earlier interaction has already exposed the committed palette', () => {
    const { start } = mount('full');
    const button = screen.getByRole('button');
    fireEvent.click(button);
    fireEvent.click(button);
    expect(start.mock.calls[1][1]?.variables?.['--theme-circle-duration']).toBe('600ms');
    expect(start.mock.calls[1][1]?.variables?.['--theme-circle-from']).toBe(`circle(${Math.hypot(innerWidth, innerHeight)}px at 0px 0px)`);
  });

  it('keeps the latest intent when consecutive inputs precede the snapshot callback', async () => {
    const { root, start, skipTransition } = mount('full');
    let late!: () => void;
    start.mockImplementationOnce(callback => {
      late = callback;
      return { ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), finished: new Promise<void>(() => {}), skipTransition };
    });
    const button = screen.getByRole('button');
    fireEvent.click(button);
    fireEvent.click(button);
    await act(async () => late());
    expect(root).toHaveAttribute('data-theme', 'light');
    expect(document.documentElement).not.toHaveAttribute('data-theme-reveal');
    expect(start).toHaveBeenCalledOnce();
    fireEvent.click(button);
    expect(root).toHaveAttribute('data-theme', 'dark');
  });

  it('cancels its own pending snapshot on unmount without erasing navigation state or committing late', async () => {
    const { unmount, start, skipTransition } = mount('full');
    let delayed!: () => void;
    start.mockImplementationOnce(callback => {
      delayed = callback;
      return { ready: Promise.reject(new Error('skipped')), updateCallbackDone: Promise.resolve(),
        finished: new Promise<void>(() => {}), skipTransition };
    });
    fireEvent.click(screen.getByRole('button'));
    document.documentElement.dataset.viewTransition = 'navigation';
    unmount();
    await act(async () => delayed());
    expect(skipTransition).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);
    expect(document.documentElement).toHaveAttribute('data-view-transition', 'navigation');
    expect(document.documentElement).not.toHaveAttribute('data-theme-reveal');
  });

  it('applies the requested palette if snapshot setup throws', () => {
    const { root, start } = mount('full');
    start.mockImplementationOnce(() => { throw new Error('document inactive'); });
    fireEvent.click(screen.getByRole('button'));
    expect(root).toHaveAttribute('data-theme', 'dark');
    expect(document.documentElement).not.toHaveAttribute('data-theme-reveal');
  });

  it('releases suppression with timers when requestAnimationFrame is absent', () => {
    vi.useFakeTimers();
    const { root, unmount } = mount('off');
    vi.stubGlobal('requestAnimationFrame', undefined);
    fireEvent.click(screen.getByRole('button', { name: '切换至深色主题' }));
    expect(root).toHaveAttribute('data-theme-switching');
    act(() => { vi.advanceTimersByTime(16); });
    expect(root).toHaveAttribute('data-theme-switching');
    act(() => { vi.advanceTimersByTime(16); });
    expect(root).not.toHaveAttribute('data-theme-switching');
    fireEvent.click(screen.getByRole('button', { name: '切换至浅色主题' }));
    unmount(); expect(vi.getTimerCount()).toBe(0);
  });
});
