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
let constrain: ReturnType<typeof vi.fn<(top: number, bottom: number) => void>>;

beforeEach(() => {
  host = document.createElement('div'); picture = document.createElement('div'); host.append(picture);
  main = document.createElement('main'); main.className = 'panel-shell__content'; document.body.append(main);
  pictureMotion = running();
  constrain = vi.fn<(top: number, bottom: number) => void>();
  Object.defineProperty(picture, 'getAnimations', { configurable: true, value: () => [pictureMotion] });
  Object.defineProperty(main, 'getAnimations', { configurable: true, value: () => [] });
  create = vi.spyOn(visualModule, 'createOutgoingVisual').mockImplementation(() => ({ host, picture,
    constrainReadingViewport: constrain, mount: () => document.body.append(host) }));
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
  it('keeps the interruption contract on webviews without Promise.withResolvers', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(Promise, 'withResolvers');
    Object.defineProperty(Promise, 'withResolvers', { configurable: true, value: undefined });
    try {
      view = startOutgoingViewTransition(() => {});
      await view.ready;
      view.skipTransition();
      await view.finished;
      expect(pictureMotion.cancel).toHaveBeenCalledOnce();
    } finally {
      if (descriptor) Object.defineProperty(Promise, 'withResolvers', descriptor);
      else Reflect.deleteProperty(Promise, 'withResolvers');
    }
  });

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
      return { host, picture, constrainReadingViewport: constrain, mount: () => document.body.append(host) };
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

  it('dismisses old paint while a visible live entrance retains its completion signal', async () => {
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
    expect(pictureMotion.cancel).toHaveBeenCalledOnce(); expect(live.cancel).not.toHaveBeenCalled();
    let done = false; void view.finished.then(() => { done = true; });
    await Promise.resolve(); expect(done).toBe(false);
    expect(document.documentElement).toHaveAttribute('data-motion-phase', 'playing');
    await Promise.resolve(); expect(done).toBe(false);
    liveFinished.resolve(); await view.finished;
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
  });

  it('keeps the current clip for its retargeting control but never revives paint dismissed by another input', async () => {
    const button = document.createElement('button');
    const icon = document.createElement('span'); button.append(icon); main.append(button);
    const input = document.createElement('input'); main.append(input);
    picture.style.clipPath = 'circle(38px at 200px 26px)';
    view = startOutgoingViewTransition(() => {}, { scope: 'theme', retargetControl: button });
    await view.ready;
    for (const type of ['focusin', 'click']) icon.dispatchEvent(new Event(type, { bubbles: true }));
    expect(host.style.opacity).toBe('');
    expect(view.currentClipPath).toBe('circle(38px at 200px 26px)');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(host.style.opacity).toBe('0');
    expect(view.currentClipPath).toBeUndefined();
    button.dispatchEvent(new Event('click', { bubbles: true }));
    expect(view.currentClipPath).toBeUndefined();
    expect(pictureMotion.cancel).toHaveBeenCalledOnce();
    await view.finished;
    expect(host.isConnected).toBe(false);
    expect(view.currentClipPath).toBeUndefined();
  });

  it('constrains the outgoing reading body only while that picture is still active', async () => {
    view = startOutgoingViewTransition(() => {});
    view.constrainReadingViewport?.(102, 532);
    expect(constrain).toHaveBeenCalledWith(102, 532);
    pictureMotion.resolve(); await view.finished;
    view.constrainReadingViewport?.(52, 596);
    expect(constrain).toHaveBeenCalledOnce();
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

  it('never mounts an outer picture cancelled synchronously by a newer transition during its update', async () => {
    const outerMount = vi.fn(() => document.body.append(host));
    const innerHost = document.createElement('div');
    const innerPicture = document.createElement('div'); innerHost.append(innerPicture);
    const innerMotion = running();
    Object.defineProperty(innerPicture, 'getAnimations', { value: () => [innerMotion] });
    create.mockImplementationOnce(() => ({ host, picture, constrainReadingViewport: constrain, mount: outerMount }))
      .mockImplementationOnce(() => ({ host: innerHost, picture: innerPicture,
        constrainReadingViewport: constrain, mount: () => document.body.append(innerHost) }));
    const outer = startOutgoingViewTransition(() => { view = startOutgoingViewTransition(() => {}); });
    await expect(outer.ready).rejects.toThrow('skipped'); await outer.finished;
    expect(outerMount, 'A stopped update must not resume mounting its discarded picture').not.toHaveBeenCalled();
    expect(host.isConnected).toBe(false); expect(innerHost.isConnected).toBe(true);
    expect(innerMotion.cancel).not.toHaveBeenCalled();
    expect(document.documentElement).toHaveAttribute('data-motion-phase', 'playing');
    innerMotion.resolve(); await view!.finished;
    expect(innerHost.isConnected).toBe(false);
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
  });

  it('cleans up if the update or insertion fails and never swallows the failure', () => {
    expect(() => startOutgoingViewTransition(() => { throw new Error('update failed'); })).toThrow('update failed');
    expect(host.isConnected).toBe(false);
    create.mockReturnValue({ host, picture, constrainReadingViewport: constrain,
      mount() { document.body.append(host); throw new Error('mount failed'); } });
    expect(() => startOutgoingViewTransition(() => {})).toThrow('mount failed');
    expect(host.isConnected).toBe(false);
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
  });

  it('prepares the live entrance before scroll restoration and keeps a replacement owner if insertion fails', async () => {
    const html = document.documentElement;
    const phases: (string | undefined)[] = [];
    const nextHost = document.createElement('div');
    const nextPicture = document.createElement('div'); nextHost.append(nextPicture);
    const nextMotion = running();
    Object.defineProperty(nextPicture, 'getAnimations', { value: () => [nextMotion] });
    create.mockImplementationOnce(() => ({
      host, picture, constrainReadingViewport: constrain,
      mount() {
        document.body.append(host);
        phases.push(html.dataset.motionPhase);
        view = startOutgoingViewTransition(() => { html.dataset.viewTransition = 'theme'; });
        throw new Error('scroll restore failed');
      },
    })).mockImplementationOnce(() => ({
      host: nextHost, picture: nextPicture, constrainReadingViewport: constrain,
      mount() { document.body.append(nextHost); },
    }));
    expect(() => startOutgoingViewTransition(() => {
      phases.push(html.dataset.motionPhase);
      html.dataset.viewTransition = 'navigation';
    }, { scope: 'navigation' })).toThrow('scroll restore failed');
    expect(phases).toEqual([undefined, 'playing']);
    expect(host.isConnected).toBe(false);
    expect(nextHost.isConnected).toBe(true);
    expect(nextMotion.cancel).not.toHaveBeenCalled();
    expect(html).toHaveAttribute('data-motion-phase', 'playing');
    nextMotion.resolve(); await view!.finished;
    expect(nextHost.isConnected).toBe(false);
    expect(html).not.toHaveAttribute('data-motion-phase');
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
