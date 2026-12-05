import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SessionVisibility } from '../../../components/layout/SessionVisibility';
import { useStageMarker } from './useStageMarker';

// IntersectionObserver may deliver multiple queued records, including records
// queued before disconnect. Keep delivery separate from observation lifetime.
const observers: QueuedObserver[] = [];
const resizeCallbacks: (() => void)[] = [];
class QueuedObserver {
  readonly disconnect = vi.fn();
  constructor(readonly deliver: (entries: IntersectionObserverEntry[]) => void,
    readonly options?: IntersectionObserverInit) { observers.push(this); }
  observe() {}
}

beforeEach(() => {
  observers.length = 0;
  resizeCallbacks.length = 0;
  vi.stubGlobal('IntersectionObserver', QueuedObserver);
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resizeCallbacks.push(callback); }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function Stage({ step }: { step: number }) {
  const heading = useStageMarker(step);
  return <h3 ref={heading}>当前阶段</h3>;
}
function View({ visible = true, step = 1 }: { visible?: boolean; step?: number }) {
  return <SessionVisibility.Provider value={visible}>
    <main><Stage step={step} /></main>
  </SessionVisibility.Provider>;
}
function entry(time: number, top: number, intersects: boolean): IntersectionObserverEntry {
  return {
    time, target: screen.getByRole('heading'), isIntersecting: intersects,
    boundingClientRect: new DOMRect(0, top, 100, 24),
    rootBounds: new DOMRect(0, 0, 400, 640),
    intersectionRect: new DOMRect(0, top, intersects ? 100 : 0, intersects ? 24 : 0),
    intersectionRatio: intersects ? 1 : 0,
  };
}
function send(observer: QueuedObserver, ...entries: IntersectionObserverEntry[]) {
  act(() => observer.deliver(entries));
}

it('reads every queued crossing and below-panel reset in a batch', () => {
  render(<View />);
  const [bounds, entrance] = observers;
  send(entrance, entry(1, 700, false), entry(2, 400, true));
  expect(screen.getByRole('heading')).toHaveAttribute('data-marked', 'true');
  send(bounds, entry(3, 600, true), entry(4, 700, false));
  expect(screen.getByRole('heading')).not.toHaveAttribute('data-marked');
});

it('keeps the newest crossing when the two observer queues arrive out of order', () => {
  render(<View />);
  const [bounds, entrance] = observers;
  send(entrance, entry(2, 400, true));
  send(bounds, entry(1, 700, false));
  expect(screen.getByRole('heading')).toHaveAttribute('data-marked', 'true');
  send(bounds, entry(4, 700, false));
  send(entrance, entry(3, 400, true));
  expect(screen.getByRole('heading')).not.toHaveAttribute('data-marked');
});

it('ignores queued callbacks from a hidden tab after fresh observers resume it', () => {
  const { rerender } = render(<View />);
  const [oldBounds, oldEntrance] = observers;
  rerender(<View visible={false} />);
  expect(oldBounds.disconnect).toHaveBeenCalledOnce();
  expect(oldEntrance.disconnect).toHaveBeenCalledOnce();
  send(oldEntrance, entry(1, 400, true));
  expect(screen.getByRole('heading')).not.toHaveAttribute('data-marked');
  rerender(<View />);
  const [bounds, entrance] = observers.slice(2);
  send(entrance, entry(3, 400, true));
  send(oldBounds, entry(2, 700, false));
  expect(screen.getByRole('heading')).toHaveAttribute('data-marked', 'true');
  send(bounds, entry(4, 700, false));
  expect(screen.getByRole('heading')).not.toHaveAttribute('data-marked');
});

it('ignores an obsolete reading line after the scrollport changes size', () => {
  render(<View />);
  const oldEntrance = observers[1];
  Object.defineProperty(screen.getByRole('main'), 'clientHeight', { value: 640, configurable: true });
  act(() => resizeCallbacks[0]());
  expect(oldEntrance.disconnect).toHaveBeenCalledOnce();
  send(oldEntrance, entry(1, 400, true));
  expect(screen.getByRole('heading')).not.toHaveAttribute('data-marked');
  send(observers.at(-1)!, entry(2, 400, true));
  expect(screen.getByRole('heading')).toHaveAttribute('data-marked', 'true');
});

it('clears the previous stage and rejects its queued draw when the current stage changes', () => {
  const { rerender } = render(<View />);
  const oldEntrance = observers[1];
  send(oldEntrance, entry(1, 400, true));
  rerender(<View step={2} />);
  expect(screen.getByRole('heading')).not.toHaveAttribute('data-marked');
  send(oldEntrance, entry(2, 400, true));
  expect(screen.getByRole('heading')).not.toHaveAttribute('data-marked');
  send(observers.at(-1)!, entry(3, 400, true));
  expect(screen.getByRole('heading')).toHaveAttribute('data-marked', 'true');
});
