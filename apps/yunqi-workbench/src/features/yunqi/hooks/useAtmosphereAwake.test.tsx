import { act, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelExpanded, SessionVisibility } from '../../../components/layout/SessionVisibility';
import { useAtmosphereAwake } from './useAtmosphereAwake';

afterEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('current atmosphere lifetime', () => {
  it('starts asleep when the document lacks focus and follows real focus events', () => {
    let focused = false;
    vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const { result } = renderHook(useAtmosphereAwake);
    expect(result.current).toBe(false);
    act(() => { focused = true; window.dispatchEvent(new Event('focus')); });
    expect(result.current).toBe(true);
    act(() => { focused = false; window.dispatchEvent(new Event('blur')); });
    expect(result.current).toBe(false);
  });

  it('does not awaken a hidden document merely because focus arrives', () => {
    let hidden = true;
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    const { result, unmount } = renderHook(useAtmosphereAwake);
    expect(result.current).toBe(false);
    act(() => window.dispatchEvent(new Event('focus')));
    expect(result.current).toBe(false);
    act(() => { hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
    expect(result.current).toBe(true);
    unmount();
    act(() => window.dispatchEvent(new Event('blur')));
  });

  it.each([[false, true], [true, false], [false, false]])('sleeps when session=%s and expanded=%s', (visible, expanded) => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const wrapper = ({ children }: PropsWithChildren) => <PanelExpanded.Provider value={expanded}>
      <SessionVisibility.Provider value={visible}>{children}</SessionVisibility.Provider>
    </PanelExpanded.Provider>;
    expect(renderHook(useAtmosphereAwake, { wrapper }).result.current).toBe(false);
  });

  it('sleeps for the native strip while still visible and focused, wakes on expansion and removes its listeners', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    let matches = true;
    const mediaEvents = new EventTarget();
    const addMedia = vi.fn((type: string, listener: EventListenerOrEventListenerObject) =>
      mediaEvents.addEventListener(type, listener));
    const removeMedia = vi.fn((type: string, listener: EventListenerOrEventListenerObject) =>
      mediaEvents.removeEventListener(type, listener));
    const media = {
      get matches() { return matches; },
      media: '(max-height: 8px)',
      addEventListener: addMedia,
      removeEventListener: removeMedia,
    } as unknown as MediaQueryList;
    const matchMedia = vi.fn(() => media);
    vi.stubGlobal('matchMedia', matchMedia);
    const addWindow = vi.fn(window.addEventListener);
    const removeWindow = vi.fn(window.removeEventListener);
    vi.stubGlobal('addEventListener', addWindow);
    vi.stubGlobal('removeEventListener', removeWindow);
    const addDocument = vi.spyOn(document, 'addEventListener');
    const removeDocument = vi.spyOn(document, 'removeEventListener');

    const { result, unmount } = renderHook(useAtmosphereAwake);
    expect(matchMedia).toHaveBeenCalledWith('(max-height: 8px)');
    expect(result.current).toBe(false);
    act(() => { matches = false; mediaEvents.dispatchEvent(new Event('change')); });
    expect(result.current).toBe(true);
    act(() => { matches = true; mediaEvents.dispatchEvent(new Event('change')); });
    expect(result.current).toBe(false);
    act(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current).toBe(false);
    act(() => { matches = false; mediaEvents.dispatchEvent(new Event('change')); });
    expect(result.current).toBe(true);

    const focusListener = addWindow.mock.calls.find(([type]) => type === 'focus')![1];
    const blurListener = addWindow.mock.calls.find(([type]) => type === 'blur')![1];
    const visibilityListener = addDocument.mock.calls.find(([type]) => type === 'visibilitychange')![1];
    unmount();
    expect(removeMedia).toHaveBeenCalledWith('change', addMedia.mock.calls[0][1]);
    expect(removeWindow).toHaveBeenCalledWith('focus', focusListener);
    expect(removeWindow).toHaveBeenCalledWith('blur', blurListener);
    expect(removeDocument).toHaveBeenCalledWith('visibilitychange', visibilityListener);
  });
});
