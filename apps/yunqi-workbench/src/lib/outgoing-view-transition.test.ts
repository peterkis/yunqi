import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { startOutgoingViewTransition, type OutgoingViewTransition } from './outgoing-view-transition';
import * as visualModule from './outgoing-visual';

function running() {
  let resolve!: () => void; let reject!: (reason: unknown) => void;
  const finished = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  const cancel = vi.fn(() => reject(new Error('cancelled')));
  return { finished, cancel, resolve } as unknown as Animation & { resolve(): void; cancel: ReturnType<typeof vi.fn> };
}
let view: OutgoingViewTransition | undefined;
let host: HTMLDivElement;
let picture: HTMLDivElement;
let main: HTMLElement;
let pictureMotion: ReturnType<typeof running>;
let create: MockInstance<typeof visualModule.createOutgoingVisual>;

beforeEach(() => {
  host = document.createElement('div'); picture = document.createElement('div'); host.append(picture);
  main = document.createElement('main'); main.className = 'panel-shell__content'; document.body.append(main);
  pictureMotion = running();
  Object.defineProperty(picture, 'getAnimations', { configurable: true, value: () => [pictureMotion] });
  Object.defineProperty(main, 'getAnimations', { configurable: true, value: () => [] });
  create = vi.spyOn(visualModule, 'createOutgoingVisual').mockImplementation(() => ({ host, picture, mount: () => document.body.append(host) }));
  document.documentElement.dataset.viewTransition = 'theme';
});

afterEach(async () => {
  view?.skipTransition(); view = undefined;
  await Promise.resolve();
  host.remove(); main.remove();
  delete document.documentElement.dataset.viewTransition;
  delete document.documentElement.dataset.motionPhase;
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('interruptible visual transition', () => {
  it('commits synchronously and finishes only when its real animation ends, without invoking native capture', async () => {
    const native = vi.fn(() => { throw new Error('native capture must never start'); });
    const descriptor = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: native });
    try {
      const commit = vi.fn(); view = startOutgoingViewTransition(commit);
      expect(commit).toHaveBeenCalledOnce(); expect(native).not.toHaveBeenCalled();
      expect(document.documentElement).toHaveAttribute('data-motion-phase', 'playing');
      await view.ready; await view.updateCallbackDone;
      let done = false; void view.finished.then(() => { done = true; });
      await Promise.resolve(); expect(done).toBe(false);
      pictureMotion.resolve(); await view.finished;
      expect(host.isConnected).toBe(false);
      expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
    } finally {
      if (descriptor) Object.defineProperty(document, 'startViewTransition', descriptor);
      else Reflect.deleteProperty(document, 'startViewTransition');
    }
  });

  it('reads the old surface before scope writes and keeps reveal variables on the picture', async () => {
    document.documentElement.dataset.viewTransition = 'navigation';
    create.mockImplementation(scope => {
      expect(scope).toBe('theme');
      expect(document.documentElement).toHaveAttribute('data-view-transition', 'navigation');
      return { host, picture, mount: () => document.body.append(host) };
    });
    view = startOutgoingViewTransition(() => {
      document.documentElement.dataset.viewTransition = 'theme';
    }, { scope: 'theme', variables: { '--theme-circle-from': 'circle(0px)', '--theme-circle-to': 'circle(800px)' } });
    await view.ready;
    expect(picture.style.getPropertyValue('--theme-circle-from')).toBe('circle(0px)');
    expect(picture.style.getPropertyValue('--theme-circle-to')).toBe('circle(800px)');
    expect(document.documentElement.style.getPropertyValue('--theme-circle-from')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--theme-circle-to')).toBe('');
  });

  it('reveals new interaction paint without ending either animation or its finish signal', async () => {
    class LiveAnimation { animationName = 'workbench-slide-in'; }
    vi.stubGlobal('CSSAnimation', LiveAnimation);
    const liveFinished = running();
    const live = Object.assign(new LiveAnimation(), liveFinished);
    Object.defineProperty(main, 'getAnimations', { value: () => [live] });
    document.documentElement.dataset.viewTransition = 'slide-fade';
    view = startOutgoingViewTransition(() => {}); await view.ready;
    const input = document.createElement('input'); main.append(input);
    const received = vi.fn(); input.addEventListener('pointerdown', received);
    input.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(received).toHaveBeenCalledOnce(); expect(host.isConnected).toBe(true);
    expect(host.style.opacity).toBe('');
    input.dispatchEvent(new Event('click', { bubbles: true }));
    expect(host.style.opacity).toBe('0');
    expect(pictureMotion.cancel).not.toHaveBeenCalled(); expect(live.cancel).not.toHaveBeenCalled();
    let done = false; void view.finished.then(() => { done = true; });
    await Promise.resolve(); expect(done).toBe(false);
    expect(document.documentElement).toHaveAttribute('data-motion-phase', 'playing');
    pictureMotion.resolve(); await Promise.resolve(); expect(done).toBe(false);
    liveFinished.resolve(); await view.finished;
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
  });

  it('supersedes an old animation without allowing its cleanup to remove a newer phase', async () => {
    const old = startOutgoingViewTransition(() => {});
    const oldMotion = pictureMotion;
    pictureMotion = running();
    view = startOutgoingViewTransition(() => {});
    expect(oldMotion.cancel).toHaveBeenCalledOnce();
    await old.finished;
    expect(document.documentElement).toHaveAttribute('data-motion-phase', 'playing');
    pictureMotion.resolve(); await view.finished;
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
  });

  it('cleans up if the update or insertion fails and never swallows the failure', () => {
    expect(() => startOutgoingViewTransition(() => { throw new Error('update failed'); })).toThrow('update failed');
    expect(host.isConnected).toBe(false);
    create.mockReturnValue({ host, picture, mount() { document.body.append(host); throw new Error('mount failed'); } });
    expect(() => startOutgoingViewTransition(() => {})).toThrow('mount failed');
    expect(host.isConnected).toBe(false);
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
  });

  it('reports a skipped decoration if the stylesheet supplies no animations', async () => {
    Object.defineProperty(picture, 'getAnimations', { value: () => [], configurable: true });
    view = startOutgoingViewTransition(() => {});
    await expect(view.ready).rejects.toThrow('skipped'); await view.finished;
    expect(host.isConnected).toBe(false);
    view.skipTransition();
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
  });
});
