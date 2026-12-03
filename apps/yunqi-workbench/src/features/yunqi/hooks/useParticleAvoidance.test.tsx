import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, type CSSProperties } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useParticleAvoidance } from './useParticleAvoidance';

const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;

function Surface({
  enabled = true,
  paused = false,
  radius = '100px',
  distance = '20px',
  revision,
  onRender,
}: {
  enabled?: boolean;
  paused?: boolean;
  radius?: string;
  distance?: string;
  revision?: string;
  onRender?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useParticleAvoidance(ref, { enabled, paused, revision });
  onRender?.();
  return <div ref={ref} data-testid="particles" style={{
    '--fusion-particle-repel-radius': radius,
    '--fusion-particle-repel-distance': distance,
  } as CSSProperties}>
    {Array.from({ length: 20 }, (_, index) =>
      <span className="fusion-particle-track" key={index}>
        <i className="fusion-particle" />
      </span>)}
  </div>;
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
  const element = screen.getByTestId('particles');
  const tracks = [...element.querySelectorAll<HTMLElement>('.fusion-particle-track')];
  const particles = [...element.querySelectorAll<HTMLElement>('.fusion-particle')];
  const rects = tracks.map((_, index) => index === 0
    ? new DOMRect(49, -1, 2, 2)
    : index === 1
      ? new DOMRect(-1, 24, 2, 2)
      : new DOMRect(149 + index * 10, -1, 2, 2));
  const bounds = tracks.map((track, index) =>
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(rects[index]));
  return { ...view, element, tracks, particles, rects, bounds };
}

beforeEach(() => {
  frames.clear();
  nextFrame = 0;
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

describe('useParticleAvoidance', () => {
  it('coalesces input into one read-then-write frame for all twenty tracks without owner rerenders', () => {
    const onRender = vi.fn();
    const { element, tracks, particles, rects, bounds } = mount({ onRender });
    const operations: string[] = [];
    bounds.forEach((measure, index) => measure.mockImplementation(() => {
      operations.push('read');
      return rects[index];
    }));
    for (const particle of particles) {
      const write = particle.style.setProperty.bind(particle.style);
      vi.spyOn(particle.style, 'setProperty').mockImplementation((name, value, priority) => {
        operations.push('write');
        write(name, value, priority);
      });
    }
    expect(frames.size).toBe(0);

    pointer(element, 'pointerenter', 10, 10);
    pointer(element, 'pointermove', 5, 5);
    pointer(element, 'pointermove', 0, 0);
    expect(frames.size).toBe(1);
    frame();

    const firstWrite = operations.indexOf('write');
    expect(firstWrite).toBe(20);
    expect(operations.slice(firstWrite)).not.toContain('read');
    expect(bounds.every(measure => measure.mock.calls.length === 1)).toBe(true);
    expect(particles[0].style.getPropertyValue('--particle-away-x')).toBe('10px');
    expect(particles[0].style.getPropertyValue('--particle-away-y')).toBe('0px');
    expect(particles[1].style.getPropertyValue('--particle-away-x')).toBe('0px');
    expect(particles[1].style.getPropertyValue('--particle-away-y')).toBe('15px');
    expect(particles[2].style.getPropertyValue('--particle-away-x')).toBe('0px');
    expect(tracks.every(track => track.style.transform === '')).toBe(true);
    expect(onRender).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);
    frame();
    expect(window.requestAnimationFrame).toHaveBeenCalledOnce();
  });

  it.each(['pointerleave', 'pointercancel', 'pause', 'disable', 'unmount'] as const)(
    'cancels pending work and lets CSS return every particle to zero on %s',
    reason => {
      const view = mount();
      const { element, particles } = view;
      pointer(element, 'pointerenter', 0, 0);
      frame();
      pointer(element, 'pointermove', 5, 5);
      expect(frames.size).toBe(1);

      if (reason === 'pause') view.rerender(<Surface paused />);
      else if (reason === 'disable') view.rerender(<Surface enabled={false} />);
      else if (reason === 'unmount') view.unmount();
      else pointer(element, reason, 5, 5);

      expect(frames.size).toBe(0);
      for (const particle of particles) {
        expect(particle.style.getPropertyValue('--particle-away-x')).toBe('0px');
        expect(particle.style.getPropertyValue('--particle-away-y')).toBe('0px');
      }
      pointer(element, 'pointermove', 0, 0);
      expect(frames.size).toBe(0);

      if (reason === 'pause' || reason === 'disable') {
        pointer(element, 'pointerenter', 0, 0);
        expect(frames.size).toBe(0);
        view.rerender(<Surface />);
      }
      if (reason !== 'unmount') {
        pointer(element, 'pointerenter', 0, 0);
        frame();
        expect(particles[0].style.getPropertyValue('--particle-away-x')).toBe('10px');
      }
    },
  );

  it('updates the existing avoidance once when amplitude changes under a stationary pointer', () => {
    const view = mount({ distance: '10px', revision: 'low' });
    pointer(view.element, 'pointerenter', 0, 0);
    frame();
    expect(view.particles[0].style.getPropertyValue('--particle-away-x')).toBe('5px');

    view.rerender(<Surface distance="20px" revision="high" />);
    expect(frames.size).toBe(1);
    frame();
    expect(view.particles[0].style.getPropertyValue('--particle-away-x')).toBe('10px');
    expect(view.bounds.every(measure => measure.mock.calls.length === 2)).toBe(true);
    expect(frames.size).toBe(0);

    pointer(view.element, 'pointerleave', 0, 0);
    view.rerender(<Surface distance="10px" revision="low" />);
    expect(frames.size).toBe(0);
    expect(view.particles[0].style.getPropertyValue('--particle-away-x')).toBe('0px');
  });

  it('uses fresh drift geometry and bounds displacement at the center, diagonally and at the radius', () => {
    const { element, particles, bounds } = mount({ radius: '100', distance: '20' });
    bounds[0].mockReturnValue(new DOMRect(-1, -1, 2, 2));
    pointer(element, 'pointerenter', 0, 0);
    frame();
    expect(particles[0].style.getPropertyValue('--particle-away-x')).toBe('20px');
    expect(particles[0].style.getPropertyValue('--particle-away-y')).toBe('0px');

    bounds[0].mockReturnValue(new DOMRect(29, 39, 2, 2));
    bounds[1].mockReturnValue(new DOMRect(99, -1, 2, 2));
    pointer(element, 'pointermove', 0, 0);
    frame();
    expect(particles[0].style.getPropertyValue('--particle-away-x')).toBe('6px');
    expect(particles[0].style.getPropertyValue('--particle-away-y')).toBe('8px');
    expect(particles[1].style.getPropertyValue('--particle-away-x')).toBe('0px');
    expect(particles[1].style.getPropertyValue('--particle-away-y')).toBe('0px');
    expect(bounds[0]).toHaveBeenCalledTimes(2);
    expect(frames.size).toBe(0);
  });

  it('accepts pen input while ignoring touch and unrelated pointer cancellation', () => {
    const { element, particles, bounds } = mount();
    pointer(element, 'pointerenter', 0, 0, 'touch', 2);
    expect(frames.size).toBe(0);
    expect(bounds[0]).not.toHaveBeenCalled();

    pointer(element, 'pointerenter', 0, 0, 'pen');
    frame();
    pointer(element, 'pointermove', 50, 0, 'touch', 2);
    pointer(element, 'pointercancel', 50, 0, 'touch', 2);
    pointer(element, 'pointerleave', 50, 0, 'pen', 99);
    expect(frames.size).toBe(0);
    expect(particles[0].style.getPropertyValue('--particle-away-x')).toBe('10px');

    pointer(element, 'pointermove', 50, 0, 'pen');
    frame();
    expect(particles[0].style.getPropertyValue('--particle-away-x')).toBe('20px');
  });

  it.each([['', '20px'], ['100px', '-1px'], ['Infinity', '20px']])(
    'stays idle for invalid radius/distance tokens %s / %s',
    (radius, distance) => {
      const { element, bounds } = mount({ radius, distance });
      pointer(element, 'pointerenter', 0, 0);
      pointer(element, 'pointermove', 5, 5);
      expect(frames.size).toBe(0);
      expect(bounds[0]).not.toHaveBeenCalled();
    },
  );

  it.each(['pause', 'disable'] as const)('resumes avoidance on the first move after %s without another enter', (reason) => {
    const onRender = vi.fn();
    const view = mount({ onRender });
    pointer(view.element, 'pointerenter', 0, 0);
    frame();
    view.rerender(<Surface paused={reason === 'pause'} enabled={reason !== 'disable'} onRender={onRender} />);
    expect(view.particles[0].style.getPropertyValue('--particle-away-x')).toBe('0px');
    pointer(view.element, 'pointermove', 1, 0);
    expect(frames.size).toBe(0);
    view.rerender(<Surface onRender={onRender} />);
    expect(frames.size).toBe(0);
    const renders = onRender.mock.calls.length;

    pointer(view.element, 'pointermove', 1, 0);
    expect(frames.size).toBe(1);
    frame();
    const displacement = Number.parseFloat(view.particles[0].style.getPropertyValue('--particle-away-x'));
    expect(displacement).toBeGreaterThan(0);
    expect(displacement).toBeLessThanOrEqual(20);
    expect(view.bounds.every(measure => measure.mock.calls.length === 2)).toBe(true);
    for (let index = 0; index < 10; index += 1) pointer(view.element, 'pointermove', 1 + index, 0);
    expect(frames.size).toBe(1);
    frame();
    expect(view.bounds.every(measure => measure.mock.calls.length === 3)).toBe(true);
    expect(onRender).toHaveBeenCalledTimes(renders);
    expect(frames.size).toBe(0);
  });

});
