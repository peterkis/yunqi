import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startOutgoingViewTransition, type OutgoingViewTransition } from './outgoing-view-transition';
import * as visuals from './outgoing-visual';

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
let oldMotion: ReturnType<typeof running>;

beforeEach(() => {
  host = document.createElement('div'); picture = document.createElement('div'); host.append(picture);
  main = document.createElement('main'); main.className = 'panel-shell__content'; document.body.append(main);
  oldMotion = running();
  Object.defineProperty(picture, 'getAnimations', { value: () => [oldMotion] });
  Object.defineProperty(main, 'getAnimations', { configurable: true, value: () => [] });
  vi.spyOn(visuals, 'createOutgoingVisual').mockImplementation(() => ({
    host, picture, mount: () => document.body.append(host), constrainReadingViewport: () => {},
  }));
});

afterEach(async () => {
  view?.skipTransition(); view = undefined;
  await Promise.resolve();
  host.remove(); main.remove();
  delete document.documentElement.dataset.viewTransition;
  delete document.documentElement.dataset.motionPhase;
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('scroll invalidates the outgoing picture', () => {
  it.each(['touchmove', 'scroll'])('reveals the live theme on %s before stale scroll coordinates can paint', async type => {
    view = startOutgoingViewTransition(() => {}, { scope: 'theme' }); await view.ready;
    const received = vi.fn(); main.addEventListener(type, received);
    if (type === 'scroll') main.scrollTop = 189;
    // Native scroll does not bubble; document capture must still observe it.
    const event = new Event(type, { bubbles: type !== 'scroll', cancelable: type !== 'scroll' });
    main.dispatchEvent(event);
    expect(received).toHaveBeenCalledOnce();
    expect(event.defaultPrevented, 'Native touch/scroll must remain available to the live page').toBe(false);
    expect(host.isConnected, 'A theme picture has no visible lifetime once its scroll coordinates are stale').toBe(false);
    expect(oldMotion.cancel).toHaveBeenCalledOnce();
    expect(view.currentClipPath).toBeUndefined();
    await view.finished;
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
  });

  it('retains the visible boundary through a touch tap on the theme reversal button', async () => {
    const button = document.createElement('button');
    const icon = document.createElement('span'); button.append(icon); main.append(button);
    picture.style.clipPath = 'circle(38px at 200px 26px)';
    view = startOutgoingViewTransition(() => {}, { scope: 'theme', retargetControl: button }); await view.ready;
    for (const type of ['pointerdown', 'touchstart', 'touchend', 'focusin', 'click']) {
      icon.dispatchEvent(new Event(type, { bubbles: true }));
    }
    expect(host.isConnected).toBe(true);
    expect(oldMotion.cancel).not.toHaveBeenCalled();
    expect(view.currentClipPath).toBe('circle(38px at 200px 26px)');
  });

  it('keeps a live incoming animation after touch movement dismisses only the old picture', async () => {
    class LiveAnimation { animationName = 'workbench-slide-in'; }
    vi.stubGlobal('CSSAnimation', LiveAnimation);
    const liveMotion = running();
    const live = Object.assign(new LiveAnimation(), liveMotion);
    Object.defineProperty(main, 'getAnimations', { value: () => [live] });
    view = startOutgoingViewTransition(() => {}, { scope: 'slide-fade' }); await view.ready;
    main.dispatchEvent(new Event('touchmove', { bubbles: true }));
    expect(host.style.opacity).toBe('0');
    expect(oldMotion.cancel).toHaveBeenCalledOnce();
    expect(liveMotion.cancel).not.toHaveBeenCalled();
    let done = false; void view.finished.then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    expect(document.documentElement).toHaveAttribute('data-motion-phase', 'playing');
    liveMotion.resolve(); await view.finished;
    expect(host.isConnected).toBe(false);
    expect(document.documentElement).not.toHaveAttribute('data-motion-phase');
  });

  it.each(['navigation', 'slide-fade'])('does not mistake a %s commit restoring its own reading position for new input', async scope => {
    main.scrollTop = 12;
    view = startOutgoingViewTransition(() => { main.scrollTop = 240; }, { scope }); await view.ready;
    // The browser queues the restoration scroll notification after the commit.
    main.dispatchEvent(new Event('scroll'));
    expect(main.scrollTop).toBe(240);
    expect(host.isConnected).toBe(true);
    expect(host.style.opacity).toBe('');
    expect(oldMotion.cancel).not.toHaveBeenCalled();
    oldMotion.resolve(); await view.finished;
  });
});
