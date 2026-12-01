import { act, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { slideFade, updateWithViewTransition } from './navigation-transition';
import * as outgoing from '../lib/outgoing-view-transition';

const original = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
afterEach(() => {
  vi.restoreAllMocks();
  if (original) Object.defineProperty(document, 'startViewTransition', original);
  else Reflect.deleteProperty(document, 'startViewTransition');
  delete document.documentElement.dataset.viewTransition;
  delete document.documentElement.dataset.navigationDirection;
});
function install(start: (callback: () => void) => unknown) {
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: vi.fn() });
  vi.spyOn(outgoing, 'startOutgoingViewTransition').mockImplementation(start as typeof outgoing.startOutgoingViewTransition);
}

describe('navigation transition guard', () => {
  it.each(['navigation', 'slide-fade'])('constrains the old reading pane to both incoming boundaries after %s commits', async scope => {
    const main = document.createElement('main');
    main.id = 'workbench-content';
    main.style.scrollPaddingBlockStart = '82px';
    document.body.append(main);
    const measure = vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ y: 20, width: 400, height: 512 }));
    let ready!: () => void;
    const constrainReadingViewport = vi.fn();
    install(callback => {
      callback();
      return { ready: new Promise<void>(resolve => { ready = resolve; }), updateCallbackDone: Promise.resolve(),
        finished: new Promise<void>(() => {}), constrainReadingViewport };
    });
    try {
      if (scope === 'navigation') updateWithViewTransition(vi.fn(), 'full');
      else slideFade(vi.fn(), 'full', 'backward');
      expect(constrainReadingViewport).not.toHaveBeenCalled();
      expect(measure).not.toHaveBeenCalled();
      ready(); await Promise.resolve();
      expect(constrainReadingViewport).toHaveBeenCalledExactlyOnceWith(102, 532);
      expect(measure).toHaveBeenCalledOnce();
    } finally { main.remove(); }
  });

  it('commits before playback and hands the actual finish signal to the probe only at ready', async () => {
    const calls: string[] = [];
    let ready!: () => void;
    const finished = new Promise<void>(() => {});
    const probe = { markActive: vi.fn(() => calls.push('active')), cancel: vi.fn() };
    const onStart = vi.fn(() => { calls.push('probe'); return probe; });
    install(callback => {
      calls.push('snapshot'); callback();
      return { ready: new Promise<void>(resolve => { ready = resolve; }), updateCallbackDone: Promise.resolve(),
        get finished() { calls.push('playback'); return finished; } };
    });
    updateWithViewTransition(() => calls.push('commit'), 'full', { onStart });
    // The commit alone does not start the countdown: preparation may outlast it.
    expect(calls).toEqual(['probe', 'snapshot', 'commit']);
    ready(); await Promise.resolve();
    expect(calls).toEqual(['probe', 'snapshot', 'commit', 'playback', 'active']);
    expect(probe.markActive).toHaveBeenCalledExactlyOnceWith(finished);
    expect(onStart).toHaveBeenCalledOnce(); expect(probe.cancel).not.toHaveBeenCalled();
  });

  it.each(['ready rejection', 'throw before commit', 'throw after commit'])('cancels the probe on %s and still commits once', async failure => {
    const probe = { markActive: vi.fn(), cancel: vi.fn() };
    const update = vi.fn();
    install(callback => {
      if (failure === 'throw before commit') throw new Error('snapshot failed');
      callback();
      if (failure === 'throw after commit') throw new Error('snapshot failed');
      return { ready: Promise.reject(new Error('skipped')), updateCallbackDone: Promise.resolve(),
        get finished() { throw new Error('must not read finished'); } };
    });
    updateWithViewTransition(update, 'full', { onStart: () => probe });
    await Promise.resolve();
    expect(update).toHaveBeenCalledOnce(); expect(probe.cancel).toHaveBeenCalledOnce();
  });

  it.each(['reduced', 'off', 'missing API'])('does not start an in-flight probe for %s', scenario => {
    const onStart = vi.fn(); const update = vi.fn();
    if (scenario === 'missing API') Reflect.deleteProperty(document, 'startViewTransition');
    else install(vi.fn());
    updateWithViewTransition(update, scenario === 'reduced' ? 'reduced' : scenario === 'off' ? 'off' : 'full', { onStart });
    expect(update).toHaveBeenCalledOnce(); expect(onStart).not.toHaveBeenCalled();
  });

  it('commits synchronously without the API', () => {
    Reflect.deleteProperty(document, 'startViewTransition');
    const update = vi.fn(() => { document.body.dataset.route = 'next'; });
    updateWithViewTransition(update, 'full');
    expect(document.body.dataset.route).toBe('next');
    expect(update).toHaveBeenCalledOnce();
    delete document.body.dataset.route;
  });

  it.each(['reduced', 'off'] as const)('does not start a transition in %s mode', level => {
    const start = vi.fn(); install(start);
    const update = vi.fn(); updateWithViewTransition(update, level);
    expect(update).toHaveBeenCalledOnce(); expect(start).not.toHaveBeenCalled();
  });

  it('falls back if the API throws before invoking the callback', () => {
    install(() => { throw new Error('unsupported'); });
    const update = vi.fn(); updateWithViewTransition(update, 'full');
    expect(update).toHaveBeenCalledOnce();
  });

  it('does not duplicate a committed update if the API then throws', () => {
    install(callback => { callback(); throw new Error('snapshot failed'); });
    const update = vi.fn(); updateWithViewTransition(update, 'full');
    expect(update).toHaveBeenCalledOnce();
  });

  it('handles asynchronous rejection, keeps the React DOM committed when update throws, and never waits for animation completion', async () => {
    install(callback => {
      const done = Promise.resolve().then(callback);
      return { ready: Promise.reject(new Error('no snapshot')), updateCallbackDone: done,
        get finished() { throw new Error('must not read animation completion'); } };
    });
    let change!: () => void;
    function Route() {
      const [route, setRoute] = useState('before');
      change = () => { setRoute('after'); throw new Error('after queueing navigation'); };
      return <p>{route}</p>;
    }
    render(<Route />);
    await act(async () => { updateWithViewTransition(change, 'full'); });
    expect(screen.getByText('after')).toBeVisible();
  });

  it('falls back on callback rejection before the browser attempted the update', async () => {
    install(() => ({ ready: Promise.reject(new Error('skip')), updateCallbackDone: Promise.reject(new Error('skip')) }));
    const update = vi.fn();
    await act(async () => { updateWithViewTransition(update, 'full'); });
    expect(update).toHaveBeenCalledOnce();
  });
});
