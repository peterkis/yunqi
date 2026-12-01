import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOutgoingVisual } from '../lib/outgoing-visual';
import { createClientStub } from '../test/learning-fixtures';
import { AppProviders } from './AppProviders';

const replaceDescriptor = Object.getOwnPropertyDescriptor(CSSStyleSheet.prototype, 'replaceSync');
const animationDescriptor = Object.getOwnPropertyDescriptor(document, 'getAnimations');
const transitionDescriptor = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
let style: HTMLStyleElement;
let parses: ReturnType<typeof vi.fn>;
let serial = 0;
let frames: Map<number, FrameRequestCallback>;
let idles: Map<number, IdleRequestCallback>;

function mount() {
  return render(<AppProviders yunqiClient={createClientStub()}><main>Ready</main></AppProviders>);
}
function readyAndIdle() {
  act(() => {
    window.dispatchEvent(new Event('load'));
    const paint = [...frames.values()]; frames.clear();
    for (const callback of paint) callback(16);
    const idle = [...idles.values()]; idles.clear();
    for (const callback of idle) callback({ didTimeout: false, timeRemaining: () => 50 });
  });
}
function copiesOf(selector: string) {
  return parses.mock.calls.filter(([text]) => String(text).includes(selector));
}
function picture() {
  const visual = createOutgoingVisual('theme'); visual.mount();
  return visual;
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  frames = new Map(); idles = new Map(); serial = 0;
  vi.stubGlobal('CSS', { supports: () => true });
  vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { const id = ++serial; frames.set(id, callback); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) => { const id = ++serial; idles.set(id, callback); return id; });
  vi.stubGlobal('cancelIdleCallback', (id: number) => idles.delete(id));
  Object.defineProperty(document, 'getAnimations', { configurable: true, value: () => [] });
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: vi.fn() });
  parses = vi.fn();
  Object.defineProperty(CSSStyleSheet.prototype, 'replaceSync', { configurable: true, value: parses });
  style = document.createElement('style');
  style.textContent = '.prewarm-example { color: rgb(1, 2, 3); }';
  document.head.append(style);
});

afterEach(() => {
  cleanup(); style.remove();
  document.querySelectorAll('[data-motion-outgoing], [data-late-test-style]').forEach(node => node.remove());
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  if (replaceDescriptor) Object.defineProperty(CSSStyleSheet.prototype, 'replaceSync', replaceDescriptor);
  else Reflect.deleteProperty(CSSStyleSheet.prototype, 'replaceSync');
  if (animationDescriptor) Object.defineProperty(document, 'getAnimations', animationDescriptor);
  else Reflect.deleteProperty(document, 'getAnimations');
  if (transitionDescriptor) Object.defineProperty(document, 'startViewTransition', transitionDescriptor);
  else Reflect.deleteProperty(document, 'startViewTransition');
});

describe('outgoing styles prepared outside the first interaction', () => {
  it('does no synchronous stylesheet parsing while mounting the providers', () => {
    mount();
    expect(copiesOf('.prewarm-example')).toHaveLength(0);
    expect(document.querySelector('[data-motion-outgoing]')).toBeNull();
  });

  it('reuses styles prepared during idle time on the first actual outgoing picture', () => {
    mount(); readyAndIdle(); parses.mockClear();
    picture();
    expect(copiesOf('.prewarm-example'), 'The first interaction must not serialize and parse a stylesheet already prepared while idle').toHaveLength(0);
  });

  it('keeps an early first interaction synchronous and does not parse its styles again when idle arrives', () => {
    mount(); picture();
    expect(copiesOf('.prewarm-example')).toHaveLength(1);
    parses.mockClear(); readyAndIdle(); picture();
    expect(copiesOf('.prewarm-example')).toHaveLength(0);
  });

  it('prepares only new late-loaded styles on demand', () => {
    mount(); readyAndIdle(); parses.mockClear();
    const late = document.createElement('style'); late.dataset.lateTestStyle = '';
    late.textContent = '.late-example { color: rgb(4, 5, 6); }';
    document.head.append(late); picture();
    expect(copiesOf('.prewarm-example')).toHaveLength(0);
    expect(copiesOf('.late-example')).toHaveLength(1);
  });

  it('cancels preparation when the owner unmounts before idle time', () => {
    const view = mount(); view.unmount(); readyAndIdle();
    expect(copiesOf('.prewarm-example')).toHaveLength(0);
  });

  it('retains the on-demand path when idle callbacks are unavailable', () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    mount(); picture();
    expect(copiesOf('.prewarm-example')).toHaveLength(1);
  });

  it('keeps optional idle preparation failure out of the live application', () => {
    const sheet = style.sheet!;
    const descriptor = Object.getOwnPropertyDescriptor(sheet, 'cssRules');
    const rules = sheet.cssRules;
    Object.defineProperty(sheet, 'cssRules', { configurable: true, get() { throw new Error('Temporarily unavailable styles'); } });
    mount();
    expect(readyAndIdle).not.toThrow();
    if (descriptor) Object.defineProperty(sheet, 'cssRules', descriptor);
    else Object.defineProperty(sheet, 'cssRules', { configurable: true, value: rules });
    expect(picture).not.toThrow();
    expect(copiesOf('.prewarm-example')).toHaveLength(1);
  });
});
