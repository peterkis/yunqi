import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MotionProvider } from '../../providers/MotionProvider';
import { SegmentedControl } from './SegmentedControl';

let resize: ResizeObserverCallback;
const disconnect = vi.fn();
const observe = vi.fn();
const unobserve = vi.fn();
let width = 80;
const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');

function Choice() {
  const [value, setValue] = useState<'a' | 'b' | ''>('a');
  return <>
    <SegmentedControl label="测量分段" value={value} onChange={setValue}
      segments={[{ value: 'a', label: '第一段' }, { value: 'b', label: '第二段' }]} />
    <button onClick={() => setValue('')}>清空选择</button>
  </>;
}


function layoutReadProbe() {
  const readers = ['offsetLeft', 'offsetWidth', 'offsetTop', 'offsetHeight', 'clientWidth'].map(key =>
    vi.mocked(Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)!.get!));
  const rectangles = [vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect'), vi.spyOn(HTMLElement.prototype, 'getClientRects')];
  const style = vi.fn(getComputedStyle);
  vi.stubGlobal('getComputedStyle', style);
  return {
    clear() {
      for (const reader of readers) reader.mockClear();
      for (const rectangle of rectangles) rectangle.mockClear();
      style.mockClear();
    },
    expectNone(elements: HTMLElement[]) {
      for (const reader of readers) expect(reader.mock.contexts.filter(element => elements.includes(element as HTMLElement))).toHaveLength(0);
      for (const rectangle of rectangles) expect(rectangle.mock.contexts.filter(element => elements.includes(element as HTMLElement))).toHaveLength(0);
      expect(style.mock.calls.filter(([element]) => elements.includes(element as HTMLElement))).toHaveLength(0);
    },
  };
}

function Controlled({ value, segments }: {
  value: string;
  segments: { value: string; label: string }[];
}) {
  return <MotionProvider><SegmentedControl label="动态分段" value={value}
    onChange={() => {}} segments={segments} /></MotionProvider>;
}

beforeEach(() => {
  width = 80;
  disconnect.mockClear(); observe.mockClear(); unobserve.mockClear();
  localStorage.clear(); sessionStorage.setItem('yunqi-motion-frame-rate', 'full');
  vi.stubGlobal('CSS', { supports: () => true });
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: vi.fn() });
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) { resize = callback; }
    observe = observe;
    unobserve = unobserve;
    disconnect = disconnect;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    return this.textContent === '第二段' ? width + 5 : 3;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(180);
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(3);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(30);
});
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear();
  if (originalTransition) Object.defineProperty(document, 'startViewTransition', originalTransition);
  else Reflect.deleteProperty(document, 'startViewTransition');
});

describe('segmented indicator geometry', () => {
  it.each(['full', 'reduced', 'off'] as const)('aligns the first paint and retargets only an active selection slide on resize in %s', level => {
    localStorage.setItem('yunqi-motion', level);
    const view = render(<MotionProvider><Choice /></MotionProvider>);
    const track = screen.getByRole('radiogroup');
    expect(vi.mocked(Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft')!.get)).not.toHaveBeenCalled();
    act(() => resize([], {} as ResizeObserver));
    expect(track).toHaveAttribute('data-indicator-ready', 'true');
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
    expect(track.style.getPropertyValue('--segment-left')).toBe('3px');
    expect(track.style.getPropertyValue('--segment-width')).toBe('80px');
    expect(track.style.getPropertyValue('--segment-top')).toBe('3px');
    expect(track.style.getPropertyValue('--segment-indicator-height')).toBe('30px');
    expect(track.querySelector('.motion-segment-indicator')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(screen.getByRole('radio', { name: '第二段' }));
    expect(track.style.getPropertyValue('--segment-left')).toBe('85px');
    expect(track).toHaveAttribute('data-indicator-animated', String(level === 'full'));
    width = 60;
    act(() => resize([], {} as ResizeObserver));
    expect(track.style.getPropertyValue('--segment-left')).toBe('65px');
    expect(track.style.getPropertyValue('--segment-width')).toBe('60px');
    expect(track).toHaveAttribute('data-indicator-animated', String(level === 'full'));
    fireEvent.click(screen.getByRole('button', { name: '清空选择' }));
    expect(track).toHaveAttribute('data-indicator-ready', 'false');
    act(() => resize([], {} as ResizeObserver));
    expect(track).toHaveAttribute('data-indicator-ready', 'false');
    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('aligns an idle or pressed indicator immediately on resize', () => {
    localStorage.setItem('yunqi-motion', 'full');
    render(<MotionProvider><Choice /></MotionProvider>);
    const track = screen.getByRole('radiogroup');
    const selected = screen.getByRole('radio', { name: '第一段' });
    act(() => resize([], {} as ResizeObserver));
    width = 70;
    act(() => resize([], {} as ResizeObserver));
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
    fireEvent.pointerDown(selected, { button: 0 });
    expect(track).toHaveAttribute('data-indicator-animated', 'true');
    width = 65;
    act(() => resize([], {} as ResizeObserver));
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
    expect(track.style.getPropertyValue('--segment-width')).toBe('65px');
  });

  it('uses window resize when ResizeObserver is unavailable, and ignores hidden zero-width tracks', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    width = 0;
    const view = render(<Choice />);
    const track = screen.getByRole('radiogroup');
    expect(track).toHaveAttribute('data-indicator-ready', 'false');
    width = 50;
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(track).toHaveAttribute('data-indicator-ready', 'true');
    expect(track.style.getPropertyValue('--segment-width')).toBe('50px');
    view.unmount();
    width = 70;
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(track.style.getPropertyValue('--segment-width')).toBe('50px');
  });

  it('uses cached unequal target geometry for pointer and keyboard selections without synchronous layout reads', () => {
    localStorage.setItem('yunqi-motion', 'full');
    vi.mocked(Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft')!.get!)
      .mockImplementation(function (this: HTMLElement) { return this.textContent === '第二段' ? 69 : 3; });
    vi.mocked(Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!.get!)
      .mockImplementation(function (this: HTMLElement) { return this.textContent === '第二段' ? 110 : 60; });
    const reads = layoutReadProbe();
    render(<MotionProvider><Choice /></MotionProvider>);
    const track = screen.getByRole('radiogroup');
    const first = screen.getByRole('radio', { name: '第一段' });
    const second = screen.getByRole('radio', { name: '第二段' });
    act(() => resize([], {} as ResizeObserver));
    reads.clear();
    fireEvent.click(second);
    reads.expectNone([track, first, second]);
    expect(track.style.getPropertyValue('--segment-left')).toBe('69px');
    expect(track.style.getPropertyValue('--segment-width')).toBe('110px');
    expect(second).toHaveAttribute('aria-checked', 'true');
    expect(first).toHaveAttribute('aria-checked', 'false');
    expect(track.querySelector('.motion-segment-indicator')).toHaveAttribute('aria-hidden', 'true');
    expect(track).toHaveAttribute('data-indicator-animated', 'true');
    reads.clear();
    fireEvent.keyDown(second, { key: 'ArrowLeft' });
    reads.expectNone([track, first, second]);
    expect(track.style.getPropertyValue('--segment-left')).toBe('3px');
    expect(track.style.getPropertyValue('--segment-width')).toBe('60px');
    expect(first).toHaveAttribute('aria-checked', 'true');
    expect(first).toHaveFocus();
  });

  it('keeps the selected-control fallback before first RO and consumes its latest selection when geometry arrives', () => {
    const reads = layoutReadProbe();
    render(<MotionProvider><Choice /></MotionProvider>);
    const track = screen.getByRole('radiogroup');
    const first = screen.getByRole('radio', { name: '第一段' });
    const second = screen.getByRole('radio', { name: '第二段' });
    reads.clear();
    fireEvent.click(second);
    reads.expectNone([track, first, second]);
    expect(track).not.toHaveAttribute('data-indicator-ready', 'true');
    expect(second).toHaveAttribute('aria-checked', 'true');
    act(() => resize([], {} as ResizeObserver));
    expect(track.style.getPropertyValue('--segment-left')).toBe('85px');
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
  });

  it('refreshes inactive geometry on an RO size/font change before the next selection and handles zero geometry', () => {
    localStorage.setItem('yunqi-motion', 'full');
    const reads = layoutReadProbe();
    render(<MotionProvider><Choice /></MotionProvider>);
    const track = screen.getByRole('radiogroup');
    const first = screen.getByRole('radio', { name: '第一段' });
    const second = screen.getByRole('radio', { name: '第二段' });
    act(() => resize([], {} as ResizeObserver));
    width = 60;
    act(() => resize([], {} as ResizeObserver));
    reads.clear();
    fireEvent.click(second);
    reads.expectNone([track, first, second]);
    expect(track.style.getPropertyValue('--segment-left')).toBe('65px');
    expect(track.style.getPropertyValue('--segment-width')).toBe('60px');
    width = 0;
    act(() => resize([], {} as ResizeObserver));
    expect(track).toHaveAttribute('data-indicator-ready', 'false');
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
    width = 70;
    act(() => resize([], {} as ResizeObserver));
    expect(track).toHaveAttribute('data-indicator-ready', 'true');
    expect(track.style.getPropertyValue('--segment-left')).toBe('75px');
    expect(track.style.getPropertyValue('--segment-width')).toBe('70px');
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
  });

  it('measures the current selection synchronously without RO even when no window resize fired', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    render(<Choice />);
    const track = screen.getByRole('radiogroup');
    width = 55;
    fireEvent.click(screen.getByRole('radio', { name: '第二段' }));
    expect(track.style.getPropertyValue('--segment-left')).toBe('60px');
    expect(track.style.getPropertyValue('--segment-width')).toBe('55px');
  });

  it('clears a missing selection without reading layout from an otherwise unchanged cached track', () => {
    const reads = layoutReadProbe();
    render(<MotionProvider><Choice /></MotionProvider>);
    const track = screen.getByRole('radiogroup');
    const first = screen.getByRole('radio', { name: '第一段' });
    const second = screen.getByRole('radio', { name: '第二段' });
    const clear = screen.getByRole('button', { name: '清空选择' });
    act(() => resize([], {} as ResizeObserver));
    reads.clear();
    fireEvent.click(clear);
    reads.expectNone([track, first, second]);
    expect(track).toHaveAttribute('data-indicator-ready', 'false');
    expect(track.style.getPropertyValue('--segment-left')).toBe('0px');
    expect(track.style.getPropertyValue('--segment-width')).toBe('0px');
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
  });

  it('realigns equal-sized reordered controls at the same selection without inventing a slide', () => {
    localStorage.setItem('yunqi-motion', 'full');
    vi.mocked(Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft')!.get!)
      .mockImplementation(function (this: HTMLElement) {
        const controls = [...(this.parentElement?.querySelectorAll(':scope > button') ?? [])];
        return controls.indexOf(this) * 82 + 3;
      });
    const segments = [{ value: 'a', label: '第一段' }, { value: 'b', label: '第二段' }];
    const view = render(<Controlled value="a" segments={segments} />);
    const track = screen.getByRole('radiogroup');
    const first = screen.getByRole('radio', { name: '第一段' });
    act(() => resize([], {} as ResizeObserver));
    expect(track.style.getPropertyValue('--segment-left')).toBe('3px');
    view.rerender(<Controlled value="a" segments={[segments[1]!, segments[0]!]} />);
    expect(screen.getByRole('radio', { name: '第一段' })).toBe(first);
    expect(track.style.getPropertyValue('--segment-left')).toBe('85px');
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
  });

  it('refreshes changed label geometry at the same selection without waiting for track resize', () => {
    localStorage.setItem('yunqi-motion', 'full');
    vi.mocked(Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft')!.get!)
      .mockImplementation(function (this: HTMLElement) {
        return this.textContent === '第二段' ? (this.previousElementSibling?.textContent === '第一段更长' ? 105 : 85) : 3;
      });
    const view = render(<Controlled value="b" segments={[{ value: 'a', label: '第一段' }, { value: 'b', label: '第二段' }]} />);
    const track = screen.getByRole('radiogroup');
    act(() => resize([], {} as ResizeObserver));
    view.rerender(<Controlled value="b" segments={[{ value: 'a', label: '第一段更长' }, { value: 'b', label: '第二段' }]} />);
    expect(track.style.getPropertyValue('--segment-left')).toBe('105px');
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
  });

  it('observes replacement controls, falls back on zero geometry, and clears listeners and the spring on cleanup', () => {
    localStorage.setItem('yunqi-motion', 'full');
    const view = render(<Controlled value="a" segments={[{ value: 'a', label: '第一段' }, { value: 'b', label: '第二段' }]} />);
    const track = screen.getByRole('radiogroup');
    const previous = screen.getByRole('radio', { name: '第一段' });
    act(() => resize([], {} as ResizeObserver));
    width = 0;
    view.rerender(<Controlled value="c" segments={[{ value: 'c', label: '第三段' }, { value: 'b', label: '第二段' }]} />);
    const replacement = screen.getByRole('radio', { name: '第三段' });
    expect(observe).toHaveBeenCalledWith(replacement);
    expect(unobserve).toHaveBeenCalledWith(previous);
    expect(replacement).toHaveAttribute('aria-checked', 'true');
    expect(track).toHaveAttribute('data-indicator-ready', 'false');
    expect(track.style.getPropertyValue('--segment-width')).toBe('0px');
    width = 90;
    act(() => resize([], {} as ResizeObserver));
    expect(track).toHaveAttribute('data-indicator-ready', 'true');
    expect(track.style.getPropertyValue('--segment-width')).toBe('90px');
    fireEvent.pointerDown(replacement, { button: 0 });
    expect(track).toHaveAttribute('data-indicator-animated', 'true');
    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
    fireEvent.pointerDown(replacement, { button: 0 });
    expect(track).toHaveAttribute('data-indicator-animated', 'false');
  });

});
