import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOutgoingSectionVisual, createOutgoingVisual } from './outgoing-visual';

const replace = Object.getOwnPropertyDescriptor(CSSStyleSheet.prototype, 'replaceSync');
const animations = Object.getOwnPropertyDescriptor(document, 'getAnimations');
let source: HTMLDivElement;
let shadow: ShadowRoot;

type ScrollWrite = { id: string; axis: 'scrollTop' | 'scrollLeft'; value: number; connected: boolean };

// Intercept only this fixture's fresh copy, before preparation can touch it.
function observeCopiedScroll(initial = { scrollTop: 0, scrollLeft: 0 }) {
  const writes: ScrollWrite[] = [];
  const positions = new Map<string, { scrollTop: number; scrollLeft: number }>();
  const clone = source.cloneNode.bind(source);
  vi.spyOn(source, 'cloneNode').mockImplementation(deep => {
    const copy = clone(deep) as HTMLElement;
    for (const node of copy.querySelectorAll<HTMLElement>('main, [data-panel-scroll], .birth-entry--sheet, textarea, select')) {
      const position = { ...initial };
      positions.set(node.id, position);
      for (const axis of ['scrollTop', 'scrollLeft'] as const) {
        Object.defineProperty(node, axis, {
          configurable: true,
          get() { throw new Error('Decorative scroll offset was read'); },
          set(value: number) {
            position[axis] = value;
            writes.push({ id: node.id, axis, value, connected: node.isConnected });
          },
        });
      }
    }
    return copy;
  });
  return { writes, positions };
}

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
  it.each(['included', 'omitted', 'empty'])('clones only visible answer rows with the focused row %s', focus => {
    source.innerHTML = `<div class="panel-shell"><ol class="constitution-answer-list">
      <li><button>First</button></li><li><button>Second</button></li>
      <li><span>3</span><button>Third</button></li><li><button>Fourth</button></li>
    </ol></div>`;
    const list = source.querySelector('ol')!;
    const rows = [...list.children];
    const visible = focus === 'empty' ? [] : rows.slice(1, 3);
    const focused = rows[focus === 'included' ? 2 : 0].querySelector('button')!;
    focused.focus();
    vi.spyOn(focused, 'matches').mockReturnValue(true);
    const style = vi.fn(() => ({ outline: '2px solid red', outlineOffset: '3px' }));
    vi.stubGlobal('getComputedStyle', style);
    Object.defineProperty(list, 'scrollTop', { get() { throw new Error('Measured an ordinary list'); } });
    const clone = vi.spyOn(Node.prototype, 'cloneNode');
    const viewport = DOMRect.fromRect({ width: 400, height: 640 });

    const visual = createOutgoingSectionVisual('constitution-review', list, viewport, viewport, visible);
    visual.mount();

    expect(clone.mock.contexts.filter((_, index) => clone.mock.calls[index][0])).toEqual(visible);
    expect([...visual.copy.children].map(row => row.textContent)).toEqual(visible.map(row => row.textContent));
    expect(style).toHaveBeenCalledTimes(focus === 'included' ? 1 : 0);
    if (focus === 'included') {
      expect(visual.copy.children[1].querySelector('button')!.style.outlineOffset).toBe('3px');
      expect(visual.copy.children[0].querySelector('button')!.style.outlineOffset).toBe('');
    }
    expect(document.activeElement).toBe(focused);
    expect(list.children).toHaveLength(4);
  });

  it.each(['navigation', 'slide-fade'])('clips only the old reading body to the incoming viewport for %s', scope => {
    source.innerHTML = '<div class="panel-shell" data-header-glass><div class="panel-shell__drilldown"><div class="ds-panel-header__text">Old title</div></div><main class="panel-shell__content">Old long body</main></div>';
    const main = source.querySelector('main')!;
    const measure = vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ y: 20, width: 400, height: 576 }));
    const visual = createOutgoingVisual(scope); visual.mount();
    // Incoming fixed actions start below y=532. Both its top chrome at 102
    // and the shorter bottom limit must cut the old y=20..596 reading pane.
    visual.constrainReadingViewport(102, 532);
    const mirror = shadow.querySelector<HTMLElement>('main')!;
    expect(mirror.style.clipPath).toBe('inset(82px 0 64px 0)');
    expect(shadow.querySelector<HTMLElement>('.ds-panel-header__text')!.style.clipPath).toBe('');
    if (scope === 'navigation') expect(shadow.querySelector<HTMLElement>('.ds-panel-header__text')!.style.visibility).toBe('visible');
    expect(measure).toHaveBeenCalledOnce();
    visual.constrainReadingViewport(0, 800);
    expect(mirror.style.clipPath).toBe('inset(0px 0 0px 0)');
    expect(measure).toHaveBeenCalledOnce();
    expect(main.style.clipPath).toBe('');
  });

  it('does not measure or constrain a whole-theme picture as a route viewport', () => {
    source.innerHTML = '<main class="panel-shell__content">Theme</main>';
    const measure = vi.spyOn(source.querySelector('main')!, 'getBoundingClientRect');
    const visual = createOutgoingVisual('theme'); visual.mount();
    visual.constrainReadingViewport(102, 532);
    expect(measure).not.toHaveBeenCalled();
    expect(shadow.querySelector<HTMLElement>('main')!.style.clipPath).toBe('');
  });

  it('does not deep-copy hidden retained bodies and keeps the visible sibling mapping and shells intact', () => {
    source.innerHTML = `<main id="workbench-content" class="panel-shell__content">
      <section id="first" class="retained-session" hidden inert><input value="private draft"><div><p>inactive body</p></div></section>
      before visible <section id="live" class="retained-session"><article><input id="visible-year" value="1980"><textarea>draft</textarea><select><option>a</option><option>b</option></select><canvas></canvas><div data-panel-scroll>reading</div></article></section>
      <section id="last" class="retained-session" hidden inert><div class="retained-session" hidden><p>nested hidden body</p></div></section>
    </main>`;
    const year = source.querySelector<HTMLInputElement>('#visible-year')!;
    year.value = '2025'; year.focus();
    source.querySelector<HTMLTextAreaElement>('#live textarea')!.value = 'edited';
    source.querySelector<HTMLSelectElement>('#live select')!.value = 'b';
    source.querySelector<HTMLElement>('#live [data-panel-scroll]')!.scrollTop = 87;
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    const original = Node.prototype.cloneNode;
    const hiddenCopies: Element[] = [];
    const deepClones: Node[] = [];
    vi.spyOn(Node.prototype, 'cloneNode').mockImplementation(function (this: Node, deep?: boolean) {
      if (deep && this instanceof Element) {
        deepClones.push(this);
        hiddenCopies.push(...this.querySelectorAll('.retained-session[hidden] *'));
        if (this.closest('.retained-session[hidden]')) hiddenCopies.push(this);
      }
      return original.call(this, deep);
    });
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(hiddenCopies).toEqual([]);
    // Keep the browser's native deep clone for visible branches instead of a
    // JavaScript visit for every text, SVG and element in the foreground.
    expect(deepClones).toContain(source.querySelector('#live'));
    const shells = [...shadow.querySelectorAll<HTMLElement>('main > .retained-session')];
    expect(shells.map(node => node.id)).toEqual(['first', 'live', 'last']);
    expect(shells[0]).toHaveAttribute('hidden'); expect(shells[0]).toHaveAttribute('inert');
    expect(shells[0]!.childNodes).toHaveLength(0); expect(shells[2]!.childNodes).toHaveLength(0);
    expect(shadow.querySelector<HTMLInputElement>('#visible-year')!.value).toBe('2025');
    expect(shadow.querySelector('textarea')!.value).toBe('edited');
    expect(shadow.querySelector('select')!.value).toBe('b');
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(source.querySelector('#live canvas'), 0, 0);
    expect(shadow.querySelector<HTMLElement>('[data-panel-scroll]')!.scrollTop).toBe(87);
    expect(source.querySelector('#first input')).toHaveValue('private draft');
    expect(source.querySelector('#last p')).toHaveTextContent('nested hidden body');
    expect(document.activeElement).toBe(year);
  });

  it('does not read omitted input, canvas, focus or animation state inside hidden retained ancestors', () => {
    source.innerHTML = '<main class="panel-shell__content"><section class="retained-session" hidden><div class="retained-session"><input><canvas></canvas><span>moving</span></div></section><p>visible body</p></main>';
    const input = source.querySelector('input')!;
    input.focus();
    Object.defineProperty(input, 'value', { get() { throw new Error('hidden field state read'); } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => { throw new Error('hidden canvas state read'); });
    vi.stubGlobal('getComputedStyle', vi.fn(() => { throw new Error('hidden focus or animation measured'); }));
    class Effect {
      constructor(readonly target: Element, readonly pseudoElement: string | null = null) {}
      getKeyframes() { throw new Error('hidden animation state read'); }
    }
    vi.stubGlobal('KeyframeEffect', Effect);
    Object.defineProperty(document, 'getAnimations', { configurable: true, value: () => [{ effect: new Effect(source.querySelector('span')!) }] });
    expect(() => { const visual = createOutgoingVisual('navigation'); visual.mount(); }).not.toThrow();
    expect(shadow.querySelector('.retained-session')!.childNodes).toHaveLength(0);
    expect(shadow.querySelector('p')).toHaveTextContent('visible body');
    expect(document.activeElement).toBe(input);
  });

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

  it.each(['theme', 'navigation', 'slide-fade'])('does not write zero scroll axes on fresh ordinary %s copies', scope => {
    source.innerHTML = '<main id="main" class="panel-shell__content"><section id="reader" data-panel-scroll>Reading</section><section id="sheet" class="birth-entry--sheet">Entry</section></main>';
    const { writes, positions } = observeCopiedScroll();
    const visual = createOutgoingVisual(scope);
    expect([...positions.keys()]).toEqual(['main', 'reader', 'sheet']);
    expect(writes).toEqual([]);

    visual.mount();

    expect(visual.host.isConnected).toBe(true);
    expect(writes).toEqual([]);
    expect([...positions.values()]).toEqual([
      { scrollTop: 0, scrollLeft: 0 }, { scrollTop: 0, scrollLeft: 0 }, { scrollTop: 0, scrollLeft: 0 },
    ]);
  });

  it('uses the exact unscaled border box for a partly open nested disclosure', () => {
    source.innerHTML = '<main><section data-disclosure-panel style="height:91.312px;box-sizing:border-box;writing-mode:horizontal-tb"></section></main>';
    const row = source.querySelector('section')!;
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ width: 300, height: 91.3125 }));
    class Effect {
      target = row;
      getKeyframes() { return [{ height: '0' }, { height: 'auto' }]; }
    }
    vi.stubGlobal('KeyframeEffect', Effect);
    Object.defineProperty(document, 'getAnimations', { configurable: true, value: () => [{ effect: new Effect() }] });
    createOutgoingVisual('theme').mount();
    expect(shadow.querySelector('section')!.style.height).toBe('91.3125px');
    expect(row.style.height).toBe('91.312px');
  });

  it('restores nonzero scroll axes only after attachment without rounding signed fractional offsets', () => {
    source.innerHTML = '<main id="main" class="panel-shell__content"><section id="reader" data-panel-scroll>Reading</section><section id="sheet" class="birth-entry--sheet">Entry</section></main>';
    for (const [id, top, left] of [['main', 12.75, 0], ['reader', 0, -6.5], ['sheet', -3.25, 4.5]] as const) {
      Object.defineProperties(source.querySelector('#' + id)!, {
        scrollTop: { configurable: true, value: top }, scrollLeft: { configurable: true, value: left },
      });
    }
    const { writes, positions } = observeCopiedScroll();
    const visual = createOutgoingVisual('theme');
    expect(writes).toEqual([]);

    visual.mount();

    expect(writes).toEqual([
      { id: 'main', axis: 'scrollTop', value: 12.75, connected: true },
      { id: 'reader', axis: 'scrollLeft', value: -6.5, connected: true },
      { id: 'sheet', axis: 'scrollTop', value: -3.25, connected: true },
      { id: 'sheet', axis: 'scrollLeft', value: 4.5, connected: true },
    ]);
    expect([...positions.values()]).toEqual([
      { scrollTop: 12.75, scrollLeft: 0 }, { scrollTop: 0, scrollLeft: -6.5 }, { scrollTop: -3.25, scrollLeft: 4.5 },
    ]);
  });

  it('restores both zero axes of native controls after value setup even when they also match ordinary scrollers', () => {
    source.innerHTML = '<textarea id="notes" data-panel-scroll class="birth-entry--sheet">draft</textarea><select id="choice" data-panel-scroll class="birth-entry--sheet" size="3"><option>a</option><option>b</option></select>';
    source.querySelector('textarea')!.value = 'edited notes';
    source.querySelector('select')!.value = 'b';
    for (const node of source.querySelectorAll('textarea, select')) {
      Object.defineProperties(node, {
        scrollTop: { configurable: true, value: 0 }, scrollLeft: { configurable: true, value: 0 },
      });
    }
    // Model a native copy scrolled by its value/selected-option setup.
    const { writes, positions } = observeCopiedScroll({ scrollTop: 63.5, scrollLeft: 9.25 });
    const visual = createOutgoingVisual('theme');
    expect(shadow.querySelector('textarea')!.value).toBe('edited notes');
    expect(shadow.querySelector('select')!.value).toBe('b');
    expect([...positions.values()]).toEqual([
      { scrollTop: 63.5, scrollLeft: 9.25 }, { scrollTop: 63.5, scrollLeft: 9.25 },
    ]);
    expect(writes).toEqual([]);

    visual.mount();

    expect(writes).toEqual([
      { id: 'notes', axis: 'scrollTop', value: 0, connected: true },
      { id: 'notes', axis: 'scrollLeft', value: 0, connected: true },
      { id: 'choice', axis: 'scrollTop', value: 0, connected: true },
      { id: 'choice', axis: 'scrollLeft', value: 0, connected: true },
    ]);
    expect([...positions.values()]).toEqual([{ scrollTop: 0, scrollLeft: 0 }, { scrollTop: 0, scrollLeft: 0 }]);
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
