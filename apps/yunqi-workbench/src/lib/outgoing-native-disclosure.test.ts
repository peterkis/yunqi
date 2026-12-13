import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { createOutgoingSectionVisual, createOutgoingVisual } from './outgoing-visual';

const replace = Object.getOwnPropertyDescriptor(CSSStyleSheet.prototype, 'replaceSync');
const animations = Object.getOwnPropertyDescriptor(document, 'getAnimations');
let source: HTMLDivElement;
let shadow: ShadowRoot;
let details: HTMLDetailsElement;
let summary: HTMLElement;
let first: HTMLElement;
let normal: Map<Element, Record<string, string>>;
let pseudo: Map<Element, Record<string, string>>;
let computed: Mock<(node: Element, name?: string | null) => CSSStyleDeclaration>;

const defaults: Record<string, string> = {
  display: 'block', position: 'static', float: 'none', writingMode: 'horizontal-tb',
  transform: 'none', scale: 'none', rotate: 'none', zoom: '1',
  contain: 'none', content: 'none', boxSizing: 'border-box', overflowY: 'visible',
  marginTop: '0px', marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px',
  borderTopWidth: '0px', borderBottomWidth: '0px',
  minHeight: '0px', maxHeight: 'none', minBlockSize: '0px', maxBlockSize: 'none',
  height: 'auto', blockSize: 'auto', opacity: '1', contentVisibility: 'visible',
};

function declaration(values: Record<string, string>): CSSStyleDeclaration {
  const properties = { ...defaults, ...values };
  return {
    ...properties,
    getPropertyValue: (name: string) => properties[name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] ?? '',
  } as unknown as CSSStyleDeclaration;
}

function measure(node: Element, y: number, height: number) {
  const rect = DOMRect.fromRect({ x: 24, y, width: 352, height });
  vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(rect);
  vi.spyOn(node, 'getClientRects').mockReturnValue([rect] as unknown as DOMRectList);
}

function typedHeight(value: string | undefined) {
  // CSS Typed OM preserves the computed keyword; getComputedStyle(height)
  // instead exposes the same used pixel string for auto and fixed heights.
  Object.defineProperty(details, 'computedStyleMap', { configurable: true,
    value: value === undefined ? undefined : () => new Map([
      ['height', { toString: () => value }], ['block-size', { toString: () => value }],
    ]),
  });
}

function nativeRule() {
  const rules = [...shadow.adoptedStyleSheets.at(-1)!.cssRules] as CSSStyleRule[];
  const rule = rules.find(value => value.selectorText.endsWith('::details-content'));
  expect(rule, 'The actual native pseudo state is frozen even when getAnimations omits its UA slot').toBeDefined();
  const mirror = shadow.querySelector<HTMLDetailsElement>('#moving')!;
  expect(mirror.matches(rule!.selectorText.replace('::details-content', ''))).toBe(true);
  return rule!.style;
}

beforeEach(() => {
  source = document.createElement('div');
  source.className = 'theme-root';
  source.dataset.motion = 'full';
  source.innerHTML = '<main><details id="moving" open><summary>Stages</summary><section>First stage</section><section>Second stage</section></details><a href="#later">Later reading</a></main>';
  document.body.append(source);
  details = source.querySelector('details')!;
  summary = details.querySelector('summary')!;
  first = details.querySelector('section')!;
  normal = new Map<Element, Record<string, string>>([
    [details, { height: '874.891px', blockSize: '874.891px' }],
    [summary, { display: 'flex', height: '44px', blockSize: '44px' }],
    [first, { paddingTop: '16px', paddingBottom: '16px' }],
  ]);
  pseudo = new Map<Element, Record<string, string>>([[details, { display: 'block', boxSizing: 'content-box',
    blockSize: '830.891px', height: '830.891px', opacity: '0.35',
    contentVisibility: 'visible', overflowY: 'clip' }]]);
  measure(details, 120, 874.890625);
  measure(summary, 120, 44);
  typedHeight('auto');
  computed = vi.fn((node: Element, name?: string | null) => declaration(
    name === '::details-content' ? pseudo.get(node) ?? { opacity: '0', contentVisibility: 'hidden', blockSize: '0px' }
      : name ? { content: 'none' } : normal.get(node) ?? {},
  ));
  vi.stubGlobal('getComputedStyle', computed);
  vi.stubGlobal('CSS', { supports: (property: string) => property.startsWith('selector(') });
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
});

describe('native disclosure paint capture', () => {
  it('preserves a fractional opening frame omitted by getAnimations without rewriting its rounded CSSOM height', () => {
    expect(document.getAnimations()).toEqual([]);
    const original = details.outerHTML;
    const visual = createOutgoingVisual('theme');
    const style = nativeRule();
    expect(style.getPropertyValue('block-size')).toBe('830.890625px');
    expect(style.getPropertyValue('opacity')).toBe('0.35');
    expect(style.getPropertyValue('content-visibility')).toBe('visible');
    for (const property of ['block-size', 'opacity', 'content-visibility']) {
      expect(style.getPropertyPriority(property)).toBe('important');
    }
    expect(details.outerHTML).toBe(original);
    expect(visual.host.isConnected).toBe(false);
    visual.mount();
    expect(visual.picture.shadowRoot).toBeNull();
    expect(shadow.querySelector<HTMLDetailsElement>('#moving')!.open).toBe(true);
    expect(shadow.querySelector('a')).toHaveTextContent('Later reading');
  });

  it('retains visible closing contents after the native open attribute has already been removed', () => {
    details.open = false;
    vi.mocked(details.getBoundingClientRect).mockReturnValue(DOMRect.fromRect({ x: 24, y: 120, width: 352, height: 84.984375 }));
    pseudo.set(details, { blockSize: '40.9844px', height: '40.9844px', opacity: '0.2', contentVisibility: 'visible', overflowY: 'clip' });
    const visual = createOutgoingVisual('theme');
    const style = nativeRule();
    expect(style.getPropertyValue('block-size')).toBe('40.984375px');
    expect(style.getPropertyValue('opacity')).toBe('0.2');
    expect(style.getPropertyValue('content-visibility')).toBe('visible');
    visual.mount();
    expect(details.open).toBe(false);
    expect(shadow.querySelector<HTMLDetailsElement>('#moving')!.open).toBe(false);
    expect(shadow.querySelector('#moving section')).toHaveTextContent('First stage');
  });

  it('reuses the static freeze sheet while isolating in-progress disclosure styles', () => {
    const opening = pseudo.get(details)!;
    pseudo.set(details, { opacity: '1', contentVisibility: 'visible' });
    createOutgoingVisual('navigation');
    const shared = shadow.adoptedStyleSheets.at(-1)!;
    const count = shared.cssRules.length;
    pseudo.set(details, opening);
    createOutgoingVisual('theme');
    expect(nativeRule().getPropertyValue('opacity')).toBe('0.35');
    expect(shadow.adoptedStyleSheets.at(-1)).not.toBe(shared);
    pseudo.set(details, { opacity: '1', contentVisibility: 'visible' });
    createOutgoingVisual('slide-fade');
    expect(shadow.adoptedStyleSheets.at(-1)).toBe(shared);
    expect(shared.cssRules).toHaveLength(count);
  });

  it('allows an ancestor translation while retaining exact unscaled height', () => {
    normal.set(source, { transform: 'matrix(1, 0, 0, 1, 0, 6)' });
    createOutgoingVisual('theme');
    expect(nativeRule().getPropertyValue('block-size')).toBe('830.890625px');
  });

  it.each([undefined, '874.890625px'])('refuses a visible transient whose computed height cannot be proved auto (%s)', value => {
    typedHeight(value);
    expect(() => createOutgoingVisual('theme')).toThrow(/native disclosure/i);
    expect(document.querySelector('[data-motion-outgoing]')).toBeNull();
    expect(details).toHaveAttribute('open');
    expect(details.style.cssText).toBe('');
  });

  it('refuses a scaled ancestor instead of treating transformed pixels as CSS block size', () => {
    normal.set(source, { transform: 'matrix(1.25, 0, 0, 1.25, 0, 0)' });
    expect(() => createOutgoingVisual('theme')).toThrow(/native disclosure/i);
    expect(document.querySelector('[data-motion-outgoing]')).toBeNull();
  });

  it.each(['host padding', 'content margin', 'grid layout'])('refuses an unproved zero-edge flow: %s', reason => {
    if (reason === 'host padding') normal.set(details, { ...normal.get(details), paddingTop: '8px' });
    if (reason === 'content margin') normal.set(first, { marginTop: '16px' });
    if (reason === 'grid layout') normal.set(details, { ...normal.get(details), display: 'grid' });
    expect(() => createOutgoingVisual('theme')).toThrow(/native disclosure/i);
    expect(document.querySelector('[data-motion-outgoing]')).toBeNull();
  });

  it('does not read native pseudo, geometry or Typed OM inside a hidden retained session', () => {
    const session = document.createElement('section');
    session.className = 'retained-session'; session.hidden = true;
    details.replaceWith(session); session.append(details);
    const read = computed.getMockImplementation()!;
    computed.mockImplementation((node: Element, name?: string | null) => {
      if (session.contains(node)) throw new Error('hidden disclosure read');
      return read(node, name);
    });
    vi.mocked(details.getBoundingClientRect).mockImplementation(() => { throw new Error('hidden disclosure measured'); });
    Object.defineProperty(details, 'computedStyleMap', { configurable: true, get() { throw new Error('hidden Typed OM read'); } });
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector('.retained-session')!.childNodes).toHaveLength(0);
    expect(session.querySelector('details')).toBe(details);
  });

  it('does not inspect folded descendant state or reject terminal details when Typed OM is absent', () => {
    const parent = document.createElement('details');
    parent.innerHTML = '<summary>Closed parent</summary>';
    details.replaceWith(parent); parent.append(details);
    const read = computed.getMockImplementation()!;
    computed.mockImplementation((node: Element, name?: string | null) => {
      if (details.contains(node)) throw new Error('folded disclosure read');
      return read(node, name);
    });
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector('details')!.open).toBe(false);
    expect(parent.open).toBe(false);
  });
});

describe('terminal closed disclosure paint omission', () => {
  beforeEach(() => {
    vi.stubGlobal('CSS', { supports: (property: string) =>
      property === 'content-visibility' || property.startsWith('selector(') });
  });

  it.each(['theme', 'navigation', 'shared-axis'])('never deep-clones or samples the folded body for %s', scope => {
    const main = source.querySelector('main')!;
    main.className = 'panel-shell__content';
    const panel = document.createElement('div');
    panel.className = 'panel-shell';
    main.replaceWith(panel); panel.append(main);
    main.scrollTop = 42.5;
    details.open = false;
    pseudo.set(details, { contentVisibility: 'hidden' });
    first.innerHTML = '<input value="live"><canvas></canvas><span>Hidden effect</span>';
    const field = first.querySelector('input')!;
    Object.defineProperty(field, 'value', { get() { throw new Error('Read a folded draft'); } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => { throw new Error('Read a folded bitmap'); });
    class Effect {
      readonly target = first.querySelector('span');
      getKeyframes() { throw new Error('Read a folded animation'); }
    }
    vi.stubGlobal('KeyframeEffect', Effect);
    Object.defineProperty(document, 'getAnimations', { configurable: true, value: () => [{ effect: new Effect() }] });
    const original = Node.prototype.cloneNode;
    const deepCopies: Node[] = [];
    vi.spyOn(Node.prototype, 'cloneNode').mockImplementation(function (this: Node, deep?: boolean) {
      if (deep) deepCopies.push(this);
      return original.call(this, deep);
    });

    const bounds = DOMRect.fromRect({ width: 400, height: 640 });
    const visual = scope === 'shared-axis'
      ? createOutgoingSectionVisual(scope, main, bounds, bounds) : createOutgoingVisual(scope);
    visual.mount();
    expect(deepCopies.some(node => node.contains(first) || first.contains(node))).toBe(false);
    expect(deepCopies).toContain(summary);
    expect(computed.mock.calls.filter(([node, pseudo]) => node === details && pseudo === '::details-content')).toHaveLength(1);
    expect(shadow.querySelector('details > section')!.childNodes).toHaveLength(0);
    expect(shadow.querySelector('summary')).toHaveTextContent('Stages');
    expect(shadow.querySelector('main')!.scrollTop).toBe(42.5);
    expect(shadow.querySelector('a')).toHaveTextContent('Later reading');
    expect(first.querySelector('input')).toBe(field);
  });

  it('shares live rectangles between layout bounds and a closing slot without losing its partially visible body', () => {
    vi.stubGlobal('innerHeight', 640);
    details.open = false;
    const visual = createOutgoingVisual('navigation'); visual.mount();
    expect(details.getBoundingClientRect).toHaveBeenCalledOnce();
    expect(summary.getBoundingClientRect).toHaveBeenCalledOnce();
    expect(computed.mock.calls.filter(([node, pseudo]) => node === details && pseudo === '::details-content')).toHaveLength(1);
    expect(nativeRule().getPropertyValue('block-size')).toBe('830.890625px');
    expect(shadow.querySelector('#moving section')).toHaveTextContent('First stage');
  });

  it('omits folded descendants before mount while preserving summary, body roots and the live draft', () => {
    details.open = false;
    pseudo.set(details, { contentVisibility: 'hidden', opacity: '0', blockSize: '0px' });
    details.innerHTML = `<section id="before-summary" data-body="before"><p>Folded first body</p></section>
      <summary data-trigger="stages">Stages <input id="summary-field" value="initial"></summary>
      <section id="draft-body" data-body="draft"><input id="private-year" value="1980">
        <input id="private-check" type="checkbox"><textarea>original</textarea>
        <select><option>a</option><option>b</option></select><canvas id="folded-canvas"></canvas></section>
      <section id="last-body" data-body="last"><p>Folded last body</p></section>`;
    summary = details.querySelector('summary')!;
    measure(details, 120, 44); measure(summary, 120, 44);
    const trigger = source.querySelector<HTMLInputElement>('#summary-field')!;
    const year = source.querySelector<HTMLInputElement>('#private-year')!;
    const check = source.querySelector<HTMLInputElement>('#private-check')!;
    const draft = source.querySelector<HTMLTextAreaElement>('textarea')!;
    const choice = source.querySelector<HTMLSelectElement>('select')!;
    trigger.value = 'summary draft'; year.value = '2001'; check.checked = true; check.indeterminate = true;
    draft.value = 'unchanged live draft'; choice.value = 'b';
    const tail = document.createElement('section');
    tail.innerHTML = '<input id="after-year" value="2020"><canvas id="after-canvas"></canvas><div data-panel-scroll>Visible reading</div>';
    source.querySelector('main')!.append(tail);
    const after = tail.querySelector('input')!;
    after.value = '2026'; after.focus();
    tail.querySelector<HTMLElement>('[data-panel-scroll]')!.scrollTop = 87;
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    const before = source.innerHTML;
    const originalSummary = summary.outerHTML;
    const originalChildren = [...details.children].map(node => [node.tagName, node.id, node.getAttribute('data-body')]);
    const liveState = [trigger.value, year.value, check.checked, check.indeterminate, draft.value, choice.value];

    const visual = createOutgoingVisual('theme');
    expect(visual.host.isConnected).toBe(false);
    const mirror = shadow.querySelector<HTMLDetailsElement>('#moving')!;
    expect(mirror.open).toBe(false);
    expect([...mirror.children].map(node => [node.tagName, node.id, node.getAttribute('data-body')])).toEqual(originalChildren);
    expect(mirror.querySelector('summary')!.outerHTML).toBe(originalSummary);
    expect(mirror.querySelector<HTMLInputElement>('#summary-field')!.value).toBe('summary draft');
    expect([...mirror.querySelectorAll(':scope > section')].map(node => node.childNodes.length)).toEqual([0, 0, 0]);
    expect(shadow.querySelector('#private-year')).toBeNull();
    expect(shadow.querySelector<HTMLInputElement>('#after-year')!.value).toBe('2026');
    expect(drawImage).toHaveBeenCalledWith(source.querySelector('#after-canvas'), 0, 0);
    visual.mount();
    expect(visual.picture.shadowRoot).toBeNull();
    expect(shadow.querySelector<HTMLElement>('[data-panel-scroll]')!.scrollTop).toBe(87);
    expect(source.innerHTML).toBe(before);
    expect([trigger.value, year.value, check.checked, check.indeterminate, draft.value, choice.value]).toEqual(liveState);
    expect(source.querySelector('#private-year')).toBe(year);
    expect(document.activeElement).toBe(after);
  });

  it('does not inspect nested folded paint and keeps later disclosure mappings and controls intact', () => {
    details.open = false;
    pseudo.set(details, { contentVisibility: 'hidden', opacity: '0', blockSize: '0px' });
    details.innerHTML = '<summary>Outer</summary><section><details id="nested"><summary>Nested</summary><div><input value="private"></div></details></section>';
    const nested = source.querySelector<HTMLDetailsElement>('#nested')!;
    const sibling = document.createElement('details');
    sibling.id = 'later';
    sibling.innerHTML = '<summary>Later <input value="initial"></summary><section data-body="later"><input value="folded"></section>';
    details.after(sibling);
    const trigger = sibling.querySelector('input')!; trigger.value = 'kept trigger';
    const read = computed.getMockImplementation()!;
    computed.mockImplementation((node: Element, name?: string | null) => {
      if (nested.contains(node)) throw new Error('nested folded paint inspected');
      return read(node, name);
    });
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector('#nested')).toBeNull();
    expect(shadow.querySelector('#moving > section')!.childNodes).toHaveLength(0);
    expect(shadow.querySelector<HTMLInputElement>('#later > summary > input')!.value).toBe('kept trigger');
    expect(shadow.querySelector('#later > section')).toHaveAttribute('data-body', 'later');
    expect(shadow.querySelector('#later > section')!.childNodes).toHaveLength(0);
    expect(nested.querySelector('input')).toHaveValue('private');
    expect(sibling.querySelector('section input')).toHaveValue('folded');
    expect(shadow.querySelector('a')).toHaveTextContent('Later reading');
  });

  it.each([true, false])('keeps the complete visible native frame when open=%s', open => {
    details.open = open;
    const visual = createOutgoingVisual('theme');
    const style = nativeRule();
    expect(style.getPropertyValue('block-size')).toBe('830.890625px');
    expect(style.getPropertyValue('content-visibility')).toBe('visible');
    expect(shadow.querySelector('#moving section')).toHaveTextContent('First stage');
    expect(shadow.querySelector('#moving section:last-child')).toHaveTextContent('Second stage');
    visual.mount();
    expect(shadow.querySelector<HTMLDetailsElement>('#moving')!.open).toBe(open);
    expect(details.querySelector('section')).toHaveTextContent('First stage');
  });

  it.each(['content-visibility', 'selector(details::details-content)'])('keeps the complete fallback when %s is unsupported', unsupported => {
    vi.stubGlobal('CSS', { supports: (property: string) => property !== unsupported });
    details.open = false;
    pseudo.set(details, { contentVisibility: 'hidden', opacity: '0', blockSize: '0px' });
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector('#moving section')).toHaveTextContent('First stage');
    expect(shadow.querySelector('#moving section:last-child')).toHaveTextContent('Second stage');
    expect(details.querySelector('section')).toHaveTextContent('First stage');
  });

  it('does not infer terminal hidden paint from a zero-sized, transparent, closed disclosure', () => {
    details.open = false;
    pseudo.set(details, { contentVisibility: 'visible', opacity: '0', blockSize: '0px' });
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector('#moving section')).toHaveTextContent('First stage');
    expect(shadow.querySelector('#moving section:last-child')).toHaveTextContent('Second stage');
    expect(details.open).toBe(false);
  });
});
