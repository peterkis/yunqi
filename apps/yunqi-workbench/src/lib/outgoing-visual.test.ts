import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOutgoingVisual } from './outgoing-visual';

const replace = Object.getOwnPropertyDescriptor(CSSStyleSheet.prototype, 'replaceSync');
const animations = Object.getOwnPropertyDescriptor(document, 'getAnimations');
let source: HTMLDivElement;
let shadow: ShadowRoot;

beforeEach(() => {
  source = document.createElement('div');
  source.className = 'theme-root';
  source.dataset.theme = 'light';
  document.body.append(source);
  const attach = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, options: ShadowRootInit) {
    shadow = attach.call(this, options);
    return shadow;
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'replaceSync', { configurable: true, value: vi.fn() });
  Object.defineProperty(document, 'getAnimations', { configurable: true, value: () => [] });
});

afterEach(() => {
  source.remove();
  document.querySelectorAll('[data-motion-outgoing]').forEach(node => node.remove());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (replace) Object.defineProperty(CSSStyleSheet.prototype, 'replaceSync', replace);
  else Reflect.deleteProperty(CSSStyleSheet.prototype, 'replaceSync');
  if (animations) Object.defineProperty(document, 'getAnimations', animations);
  else Reflect.deleteProperty(document, 'getAnimations');
  delete document.documentElement.dataset.motionPhase;
  delete document.documentElement.dataset.viewTransition;
});

describe('paint-only outgoing copy', () => {
  it('isolates duplicate IDs and forms, retains values and scroll positions, and leaves live focus in place', () => {
    source.innerHTML = `<main id="workbench-content" class="panel-shell__content"><input id="year" value="1980"><input type="checkbox"><textarea>draft</textarea><select><option>a</option><option>b</option></select><section data-panel-scroll><p>reading</p></section></main>`;
    const year = source.querySelector('input')!;
    year.value = '2025';
    year.focus();
    const check = source.querySelector<HTMLInputElement>('[type="checkbox"]')!;
    check.checked = true; check.indeterminate = true;
    source.querySelector('textarea')!.value = 'typed text';
    source.querySelector('select')!.value = 'b';
    source.querySelector('main')!.scrollTop = 321;
    source.querySelector<HTMLElement>('[data-panel-scroll]')!.scrollTop = 87;
    const visual = createOutgoingVisual('theme');
    visual.mount();
    expect(visual.host.inert).toBe(true);
    expect(visual.host).toHaveAttribute('aria-hidden', 'true');
    expect(visual.picture.shadowRoot).toBeNull();
    expect(document.querySelectorAll('#year')).toHaveLength(1);
    expect(document.activeElement).toBe(year);
    expect(shadow.querySelector<HTMLInputElement>('#year')!.value).toBe('2025');
    expect(shadow.querySelector<HTMLInputElement>('[type="checkbox"]')!.checked).toBe(true);
    expect(shadow.querySelector<HTMLInputElement>('[type="checkbox"]')!.indeterminate).toBe(true);
    expect(shadow.querySelector('textarea')!.value).toBe('typed text');
    expect(shadow.querySelector('select')!.value).toBe('b');
    expect(shadow.querySelector('main')!.scrollTop).toBe(321);
    expect(shadow.querySelector<HTMLElement>('[data-panel-scroll]')!.scrollTop).toBe(87);
  });

  it('preserves the focused control ring without moving focus into the decorative copy', () => {
    const style = document.createElement('style');
    style.textContent = '.theme-root button:focus { outline: 2px solid rgb(12, 40, 30); outline-offset: 3px; }';
    document.head.append(style);
    source.innerHTML = '<button>Theme</button>';
    const button = source.querySelector('button')!;
    button.focus();
    try {
      const before = getComputedStyle(button);
      expect(before.outline).toContain('2px solid');
      const visual = createOutgoingVisual('theme'); visual.mount();
      const mirror = shadow.querySelector('button')!;
      expect(mirror.style.outline).toBe(before.outline);
      expect(mirror.style.outlineOffset).toBe('3px');
      expect(mirror.style.getPropertyPriority('outline')).toBe('important');
      expect(document.activeElement).toBe(button);
    } finally { style.remove(); }
  });

  it('does not measure hidden or folded scrolling content and preserves closed details', () => {
    source.innerHTML = '<main class="panel-shell__content"><details><summary>Closed</summary><textarea>folded</textarea></details><section hidden><div data-panel-scroll>hidden reader</div></section></main>';
    for (const node of source.querySelectorAll('textarea, [data-panel-scroll]')) {
      Object.defineProperty(node, 'scrollTop', { get() { throw new Error('folded content measured'); } });
    }
    const visual = createOutgoingVisual('slide-fade'); visual.mount();
    expect(shadow.querySelector('details')!.open).toBe(false);
    expect(shadow.querySelector<HTMLElement>('html')!.style.visibility).toBe('hidden');
    expect(shadow.querySelector<HTMLElement>('main')!.style.visibility).toBe('visible');
    expect(shadow.querySelector<HTMLElement>('main')!.style.clipPath).toBe('');
  });

  it('preserves the ancestor shell but reveals only the route title and reading surface for navigation', () => {
    document.documentElement.dataset.motionPhase = 'playing';
    document.documentElement.dataset.viewTransition = 'slide-fade';
    source.innerHTML = '<div class="panel-shell" data-header-glass><header>fixed chrome</header><div class="panel-shell__drilldown"><div class="ds-panel-header__text">Title</div></div><main class="panel-shell__content">Body</main></div>';
    const visual = createOutgoingVisual('navigation'); visual.mount();
    expect(shadow.querySelector<HTMLElement>('html')).not.toHaveAttribute('data-motion-phase');
    expect(shadow.querySelector<HTMLElement>('html')).not.toHaveAttribute('data-view-transition');
    expect(shadow.querySelector<HTMLElement>('html')!.style.visibility).toBe('hidden');
    expect(shadow.querySelector<HTMLElement>('.ds-panel-header__text')!.style.visibility).toBe('visible');
    expect(shadow.querySelector<HTMLElement>('main')!.style.visibility).toBe('visible');
    expect(shadow.querySelector<HTMLElement>('main')!.style.clipPath).toContain('--panel-covered-top');
    expect(document.querySelector('header')).toBe(source.querySelector('header'));
  });

  it('copies a canvas bitmap and freezes only actually animated HTML and SVG properties', () => {
    source.innerHTML = '<canvas></canvas><span style="opacity:0.45">moving</span><svg><circle style="stroke-dashoffset:25px"></circle></svg>';
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    class Effect {
      constructor(readonly target: Element | null, readonly frames: Record<string, unknown>[], readonly pseudoElement: string | null = null) {}
      getKeyframes() { return this.frames; }
    }
    vi.stubGlobal('KeyframeEffect', Effect);
    const span = source.querySelector('span')!; const circle = source.querySelector('circle')!;
    const computed = window.getComputedStyle;
    vi.stubGlobal('getComputedStyle', vi.fn((target: Element, pseudo?: string | null) => pseudo
      ? { getPropertyValue: () => '0.5' } as unknown as CSSStyleDeclaration : computed(target)));
    Object.defineProperty(document, 'getAnimations', { configurable: true, value: () => [
      { effect: new Effect(span, [{ opacity: 0, offset: 0, computedOffset: 0, composite: 'replace', easing: 'linear' }]) },
      { effect: new Effect(circle, [{ strokeDashoffset: 0 }]) },
      { effect: new Effect(span, [{ opacity: 0 }], '::before') },
      { effect: new Effect(span, [{ opacity: 0 }], '::after') },
      { effect: new Effect(document.body, []) }, { effect: null },
    ] });
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(drawImage).toHaveBeenCalledWith(source.querySelector('canvas'), 0, 0);
    expect(shadow.querySelector('span')!.style.opacity).toBe('0.45');
    expect(shadow.querySelector('circle')!.style.strokeDashoffset).toBe('25px');
    expect(shadow.querySelector('span')).toHaveAttribute('data-motion-frozen');
    const frozenRules = [...shadow.adoptedStyleSheets.at(-1)!.cssRules] as CSSStyleRule[];
    expect(frozenRules.map(rule => rule.selectorText)).toEqual(['[data-motion-frozen="0"]::before', '[data-motion-frozen="0"]::after']);
    for (const rule of frozenRules) {
      expect(rule.style.opacity).toBe('0.5');
      expect(rule.style.getPropertyPriority('opacity')).toBe('important');
    }
  });

  it('uses only already loaded styles and refuses an unavailable stylesheet API without attaching a copy', () => {
    const style = document.createElement('style'); style.textContent = '.old-palette { color: #123456; }'; document.head.append(style);
    try {
      const visual = createOutgoingVisual('theme'); visual.mount();
      expect(CSSStyleSheet.prototype.replaceSync).toHaveBeenCalledWith(expect.stringContaining('.old-palette'));
      visual.host.remove();
      Reflect.deleteProperty(CSSStyleSheet.prototype, 'replaceSync');
      expect(() => createOutgoingVisual('theme')).toThrow();
      expect(document.querySelector('[data-motion-outgoing]')).toBeNull();
    } finally { style.remove(); }
  });

  it('does not leave an overlay behind when the source is unavailable', () => {
    source.remove();
    expect(() => createOutgoingVisual('theme')).toThrow('No workbench surface');
    expect(document.querySelector('[data-motion-outgoing]')).toBeNull();
  });
});
