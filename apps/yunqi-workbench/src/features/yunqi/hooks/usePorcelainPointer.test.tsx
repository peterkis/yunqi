import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, type CSSProperties } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePorcelainPointer } from './usePorcelainPointer';

const frames = new Map<number, FrameRequestCallback>();
const observers: TestResizeObserver[] = [];
let nextFrame = 0;

class TestResizeObserver {
  readonly observed = new Set<Element>();
  disconnected = false;
  constructor(private readonly callback: ResizeObserverCallback) {
    observers.push(this);
  }
  observe(element: Element) { this.observed.add(element); }
  disconnect() { this.disconnected = true; this.observed.clear(); }
  deliver() { this.callback([], this as unknown as ResizeObserver); }
}

function Surface({
  enabled = true,
  paused = false,
  limit = '3',
  revision,
  onRender,
}: {
  enabled?: boolean;
  paused?: boolean;
  limit?: string;
  revision?: string;
  onRender?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  usePorcelainPointer(ref, { enabled, paused, revision });
  onRender?.();
  return <div ref={ref} data-testid="surface"
    style={{ '--fusion-tilt-limit': limit } as CSSProperties}>Current facts</div>;
}

function pointer(
  element: HTMLElement,
  type: string,
  clientX: number,
  clientY: number,
  pointerType = 'mouse',
  pointerId = 1,
) {
  const event = new MouseEvent(type, { clientX, clientY });
  Object.defineProperties(event, {
    pointerType: { value: pointerType },
    pointerId: { value: pointerId },
  });
  fireEvent(element, event);
}

function frame() {
  act(() => {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(0);
  });
}

function mount(props: Parameters<typeof Surface>[0] = {}) {
  const view = render(<Surface {...props} />);
  const element = screen.getByTestId('surface');
  const bounds = vi.spyOn(element, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(100, 50, 200, 100));
  return { ...view, element, bounds };
}

beforeEach(() => {
  frames.clear();
  observers.length = 0;
  nextFrame = 0;
  vi.stubGlobal('ResizeObserver', TestResizeObserver);
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn((handle: number) => frames.delete(handle)));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('usePorcelainPointer', () => {
  it('coalesces pointer movement into one visual frame without rerendering its owner', () => {
    const onRender = vi.fn();
    const { element, bounds } = mount({ onRender });
    expect(frames.size).toBe(0);

    pointer(element, 'pointerenter', 150, 75);
    pointer(element, 'pointermove', 200, 100);
    pointer(element, 'pointermove', 250, 75);
    expect(frames.size).toBe(1);
    expect(bounds).toHaveBeenCalledOnce();

    frame();
    expect(element).toHaveAttribute('data-pointer-active', 'true');
    expect(element.style.getPropertyValue('--fusion-pointer-x')).toBe('150px');
    expect(element.style.getPropertyValue('--fusion-pointer-y')).toBe('25px');
    expect(element.style.getPropertyValue('--fusion-tilt-x')).toBe('1.5deg');
    expect(element.style.getPropertyValue('--fusion-tilt-y')).toBe('1.5deg');
    expect(element.style.transform).toBe('');
    expect(bounds).toHaveBeenCalledOnce();
    expect(onRender).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);
    frame();
    expect(window.requestAnimationFrame).toHaveBeenCalledOnce();
  });

  it.each(['pointerleave', 'pointercancel', 'pause', 'disable', 'unmount'] as const)(
    'returns to neutral and stops pending work on %s',
    reason => {
      const view = mount();
      const { element } = view;
      pointer(element, 'pointerenter', 250, 75);
      frame();
      pointer(element, 'pointermove', 200, 100);
      expect(frames.size).toBe(1);

      if (reason === 'pause') view.rerender(<Surface paused />);
      else if (reason === 'disable') view.rerender(<Surface enabled={false} />);
      else if (reason === 'unmount') view.unmount();
      else pointer(element, reason, 200, 100);

      expect(frames.size).toBe(0);
      expect(element).not.toHaveAttribute('data-pointer-active');
      for (const name of ['pointer-x', 'pointer-y', 'tilt-x', 'tilt-y']) {
        expect(element.style.getPropertyValue(`--fusion-${name}`)).toBe('');
      }
      expect(element.style.getPropertyValue('--fusion-tilt-limit')).toBe('3');
      expect(observers[0].disconnected).toBe(true);
      pointer(element, 'pointermove', 250, 75);
      expect(frames.size).toBe(0);

      if (reason === 'pause' || reason === 'disable') {
        pointer(element, 'pointerenter', 250, 75);
        expect(frames.size).toBe(0);
        view.rerender(<Surface />);
      }
      if (reason !== 'unmount') {
        pointer(element, 'pointerenter', 200, 100);
        frame();
        expect(element).toHaveAttribute('data-pointer-active', 'true');
        expect(element.style.getPropertyValue('--fusion-tilt-x')).toBe('0deg');
        expect(element.style.getPropertyValue('--fusion-tilt-y')).toBe('0deg');
      }
    },
  );

  it('remeasures once per frame after captured scroll or resize and releases observers on exit', () => {
    const { element, bounds } = mount();
    expect(observers).toHaveLength(0);
    pointer(element, 'pointerenter', 250, 75);
    frame();
    expect(observers[0].observed.has(element)).toBe(true);

    bounds.mockReturnValue(new DOMRect(150, 25, 200, 100));
    fireEvent.scroll(document.body);
    fireEvent.scroll(document.body);
    window.dispatchEvent(new Event('resize'));
    pointer(element, 'pointermove', 250, 75);
    expect(bounds).toHaveBeenCalledOnce();
    expect(frames.size).toBe(1);
    frame();
    expect(bounds).toHaveBeenCalledTimes(2);
    expect(element.style.getPropertyValue('--fusion-pointer-x')).toBe('100px');
    expect(element.style.getPropertyValue('--fusion-pointer-y')).toBe('50px');
    expect(element.style.getPropertyValue('--fusion-tilt-x')).toBe('0deg');
    expect(element.style.getPropertyValue('--fusion-tilt-y')).toBe('0deg');

    bounds.mockReturnValue(new DOMRect(150, 25, 400, 200));
    act(() => { observers[0].deliver(); observers[0].deliver(); });
    expect(bounds).toHaveBeenCalledTimes(2);
    expect(frames.size).toBe(1);
    frame();
    expect(bounds).toHaveBeenCalledTimes(3);
    expect(element.style.getPropertyValue('--fusion-tilt-x')).toBe('1.5deg');
    expect(element.style.getPropertyValue('--fusion-tilt-y')).toBe('-1.5deg');

    pointer(element, 'pointerleave', 250, 75);
    expect(observers[0].disconnected).toBe(true);
    fireEvent.scroll(document.body);
    window.dispatchEvent(new Event('resize'));
    act(() => observers[0].deliver());
    expect(frames.size).toBe(0);
    expect(bounds).toHaveBeenCalledTimes(3);
  });

  it('keeps pen coordinates inside the surface and both tilt axes inside the supplied limit', () => {
    const { element } = mount();
    pointer(element, 'pointerenter', 500, -100, 'pen');
    frame();
    expect(element.style.getPropertyValue('--fusion-pointer-x')).toBe('200px');
    expect(element.style.getPropertyValue('--fusion-pointer-y')).toBe('0px');
    expect(element.style.getPropertyValue('--fusion-tilt-x')).toBe('3deg');
    expect(element.style.getPropertyValue('--fusion-tilt-y')).toBe('3deg');

    pointer(element, 'pointermove', -100, 500, 'pen');
    frame();
    expect(element.style.getPropertyValue('--fusion-pointer-x')).toBe('0px');
    expect(element.style.getPropertyValue('--fusion-pointer-y')).toBe('100px');
    expect(element.style.getPropertyValue('--fusion-tilt-x')).toBe('-3deg');
    expect(element.style.getPropertyValue('--fusion-tilt-y')).toBe('-3deg');
  });

  it.each(['', '-3', 'Infinity', 'calc(3 * 1)'])(
    'falls back to zero tilt for missing or invalid numeric token %s',
    limit => {
      const { element } = mount({ limit });
      pointer(element, 'pointerenter', 250, 75);
      frame();
      expect(element.style.getPropertyValue('--fusion-pointer-x')).toBe('150px');
      expect(element.style.getPropertyValue('--fusion-tilt-x')).toBe('0deg');
      expect(element.style.getPropertyValue('--fusion-tilt-y')).toBe('0deg');
    },
  );

  it('ignores touch and unrelated pointer events without disturbing the active mouse', () => {
    const { element, bounds } = mount();
    pointer(element, 'pointerenter', 250, 75, 'touch', 2);
    expect(frames.size).toBe(0);
    expect(bounds).not.toHaveBeenCalled();
    expect(observers).toHaveLength(0);

    pointer(element, 'pointerenter', 200, 100);
    frame();
    pointer(element, 'pointermove', 300, 50, 'touch', 2);
    pointer(element, 'pointercancel', 300, 50, 'touch', 2);
    pointer(element, 'pointerleave', 300, 50, 'touch', 2);
    pointer(element, 'pointermove', 300, 50, 'mouse', 99);
    expect(frames.size).toBe(0);
    expect(element).toHaveAttribute('data-pointer-active', 'true');
    expect(element.style.getPropertyValue('--fusion-tilt-x')).toBe('0deg');

    pointer(element, 'pointermove', 250, 75);
    frame();
    expect(element.style.getPropertyValue('--fusion-tilt-x')).toBe('1.5deg');
  });

  it.each([[0, 100], [200, 0]])(
    'returns to neutral if its layout becomes %s by %s',
    (width, height) => {
      const { element, bounds } = mount();
      pointer(element, 'pointerenter', 250, 75);
      frame();

      bounds.mockReturnValue(new DOMRect(100, 50, width, height));
      act(() => observers[0].deliver());
      frame();
      expect(element).not.toHaveAttribute('data-pointer-active');
      expect(element.style.getPropertyValue('--fusion-pointer-x')).toBe('');
      expect(element.style.getPropertyValue('--fusion-tilt-x')).toBe('');
      expect(observers[0].disconnected).toBe(true);
      expect(frames.size).toBe(0);
    },
  );

  it('applies a new amplitude revision at the last pointer position without another enter', () => {
    const view = mount({ limit: '1', revision: 'low' });
    pointer(view.element, 'pointerenter', 250, 75);
    frame();
    expect(view.element.style.getPropertyValue('--fusion-tilt-x')).toBe('0.5deg');

    view.rerender(<Surface limit="3" revision="high" />);
    expect(frames.size).toBe(1);
    frame();
    expect(view.element.style.getPropertyValue('--fusion-tilt-x')).toBe('1.5deg');
    expect(view.element.style.getPropertyValue('--fusion-tilt-y')).toBe('1.5deg');
    expect(view.bounds).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);

    pointer(view.element, 'pointerleave', 250, 75);
    view.rerender(<Surface limit="1" revision="low" />);
    expect(frames.size).toBe(0);
    expect(view.element).not.toHaveAttribute('data-pointer-active');
  });

  it.each(['pause', 'disable'] as const)('resumes light and tilt on the first move after %s without another enter', (reason) => {
    const onRender = vi.fn();
    const view = mount({ onRender });
    pointer(view.element, 'pointerenter', 250, 75);
    frame();
    view.rerender(<Surface paused={reason === 'pause'} enabled={reason !== 'disable'} onRender={onRender} />);
    expect(view.element).not.toHaveAttribute('data-pointer-active');
    pointer(view.element, 'pointermove', 251, 75);
    expect(frames.size).toBe(0);
    view.rerender(<Surface onRender={onRender} />);
    expect(frames.size).toBe(0);
    const renders = onRender.mock.calls.length;

    pointer(view.element, 'pointermove', 251, 75);
    expect(frames.size).toBe(1);
    frame();
    expect(view.element).toHaveAttribute('data-pointer-active', 'true');
    expect(view.element.style.getPropertyValue('--fusion-pointer-x')).toBe('151px');
    expect(view.element.style.getPropertyValue('--fusion-tilt-x')).toBe('1.5deg');
    expect(view.bounds).toHaveBeenCalledTimes(2);
    for (let index = 0; index < 10; index += 1) pointer(view.element, 'pointermove', 251 + index, 75);
    expect(frames.size).toBe(1);
    frame();
    expect(view.bounds).toHaveBeenCalledTimes(2);
    expect(onRender).toHaveBeenCalledTimes(renders);
    expect(frames.size).toBe(0);
  });

});
