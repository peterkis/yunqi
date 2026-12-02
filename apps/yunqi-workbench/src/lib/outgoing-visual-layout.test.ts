import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOutgoingVisual } from './outgoing-visual';

let surface: HTMLDivElement;
let shadow: ShadowRoot;
const originalReplace = Object.getOwnPropertyDescriptor(CSSStyleSheet.prototype, 'replaceSync');
const originalAnimations = Object.getOwnPropertyDescriptor(document, 'getAnimations');
const rect = (y: number, height: number) => DOMRect.fromRect({ x: 16, y, width: 368, height });

beforeEach(() => {
  vi.stubGlobal('CSS', { supports: () => true });
  vi.stubGlobal('innerHeight', 640);
  vi.stubGlobal('innerWidth', 400);
  surface = document.createElement('div');
  surface.className = 'theme-root';
  surface.innerHTML = `<main class="panel-shell__content"><div id="stack" style="display:grid">
    <article id="above" style="display:grid;width:368px;height:200px"><div data-panel-scroll>Old offscreen reading</div></article>
    <article id="visible" style="display:grid;width:368px;height:240px"><p>Visible reading</p><div data-panel-scroll>Nested visible reading</div></article>
    <article id="below" style="display:grid;width:368px;height:300px"><p>Later offscreen reading</p></article>
  </div></main>`;
  document.body.append(surface);
  const attach = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, options: ShadowRootInit) {
    shadow = attach.call(this, options); return shadow;
  });
  Object.defineProperty(CSSStyleSheet.prototype, 'replaceSync', { configurable: true, value: vi.fn() });
  Object.defineProperty(document, 'getAnimations', { configurable: true, value: () => [] });
  vi.spyOn(surface.querySelector('#stack')!, 'getBoundingClientRect').mockReturnValue(rect(-500, 1800));
  vi.spyOn(surface.querySelector('#above')!, 'getBoundingClientRect').mockReturnValue(rect(-500, 200));
  vi.spyOn(surface.querySelector('#visible')!, 'getBoundingClientRect').mockReturnValue(rect(150, 240));
  vi.spyOn(surface.querySelector('#below')!, 'getBoundingClientRect').mockReturnValue(rect(900, 300));
});

afterEach(() => {
  surface.remove();
  document.querySelectorAll('[data-motion-outgoing]').forEach(node => node.remove());
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  if (originalReplace) Object.defineProperty(CSSStyleSheet.prototype, 'replaceSync', originalReplace);
  else Reflect.deleteProperty(CSSStyleSheet.prototype, 'replaceSync');
  if (originalAnimations) Object.defineProperty(document, 'getAnimations', originalAnimations);
  else Reflect.deleteProperty(document, 'getAnimations');
});

describe('bounded outgoing layout', () => {
  it('keeps offscreen boxes and contents but skips their descendant layout without changing the live surface', () => {
    const before = surface.innerHTML;
    const visual = createOutgoingVisual('theme'); visual.mount();
    for (const [id, height] of [['above', '200px'], ['below', '300px']]) {
      const copy = shadow.querySelector<HTMLElement>('#' + id)!;
      expect(copy.style.contentVisibility).toBe('hidden');
      expect(copy.style.height).toBe(height);
      expect(copy.style.width).toBe('368px');
      expect(copy.children.length).toBeGreaterThan(0);
    }
    expect(shadow.querySelector<HTMLElement>('#visible')!.style.contentVisibility).toBe('');
    expect(shadow.querySelector('#visible p')).toHaveTextContent('Visible reading');
    expect(surface.innerHTML).toBe(before);
    expect(visual.host.inert).toBe(true);
    expect(visual.picture.shadowRoot).toBeNull();
  });

  it('restores visible nested scrolling but never forces layout inside a skipped box', () => {
    surface.querySelector('main')!.scrollTop = 321;
    surface.querySelector<HTMLElement>('#above [data-panel-scroll]')!.scrollTop = 77;
    surface.querySelector<HTMLElement>('#visible [data-panel-scroll]')!.scrollTop = 87;
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector('main')!.scrollTop).toBe(321);
    expect(shadow.querySelector<HTMLElement>('#visible [data-panel-scroll]')!.scrollTop).toBe(87);
    expect(shadow.querySelector<HTMLElement>('#above [data-panel-scroll]')!.scrollTop).toBe(0);
    expect(surface.querySelector<HTMLElement>('#above [data-panel-scroll]')!.scrollTop).toBe(77);
  });

  it('keeps an offscreen ancestor when its fixed or sticky descendant still paints in the viewport', () => {
    const descendant = surface.querySelector<HTMLElement>('#above [data-panel-scroll]')!;
    descendant.style.position = 'fixed';
    vi.spyOn(descendant, 'getBoundingClientRect').mockReturnValue(rect(210, 40));
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector<HTMLElement>('#above')!.style.contentVisibility).toBe('');
    expect(shadow.querySelector<HTMLElement>('#above [data-panel-scroll]')!.style.position).toBe('fixed');
  });

  it('keeps nearby box effects within the viewport guard band', () => {
    vi.mocked(surface.querySelector('#above')!.getBoundingClientRect).mockReturnValue(rect(-220, 200));
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector<HTMLElement>('#above')!.style.contentVisibility).toBe('');
  });

  it('does not size-contain an ordinary wrapper whose children can collapse margins through it', () => {
    surface.querySelector<HTMLElement>('#above')!.style.display = 'block';
    surface.querySelector<HTMLElement>('#stack')!.style.display = 'block';
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector<HTMLElement>('#above')!.style.contentVisibility).toBe('');
  });

  it('never measures descendants of hidden sessions or closed disclosure bodies', () => {
    const hidden = document.createElement('div'); hidden.className = 'retained-session'; hidden.hidden = true;
    hidden.innerHTML = '<div>Unvisited draft</div>'; surface.querySelector('main')!.append(hidden);
    const details = document.createElement('details'); details.innerHTML = '<summary>Closed</summary><div>Folded body</div>';
    surface.querySelector('#stack')!.append(details);
    vi.spyOn(hidden.firstElementChild!, 'getBoundingClientRect').mockImplementation(() => { throw Error('Hidden state measured'); });
    vi.spyOn(details.lastElementChild!, 'getBoundingClientRect').mockImplementation(() => { throw Error('Folded body measured'); });
    expect(() => { const visual = createOutgoingVisual('theme'); visual.mount(); }).not.toThrow();
    expect(shadow.querySelector('.retained-session')!.childNodes).toHaveLength(0);
  });

  it('preserves fractional used sizes instead of rounding serialized computed dimensions back into layout', () => {
    surface.querySelector<HTMLElement>('#above')!.style.height = '199.984px';
    vi.mocked(surface.querySelector('#above')!.getBoundingClientRect).mockReturnValue(rect(-500, 199.984375));
    const visual = createOutgoingVisual('theme'); visual.mount();
    const mirror = shadow.querySelector<HTMLElement>('#above')!;
    expect(mirror.style.height).toBe('199.984375px');
    expect(mirror.style.minHeight).toBe('199.984375px');
    expect(mirror.style.maxHeight).toBe('199.984375px');
  });

  it('does not substitute transformed screen dimensions for the original flow dimensions', () => {
    surface.style.transform = 'matrix(0.98, 0, 0, 0.98, 0, 0)';
    vi.mocked(surface.querySelector('#above')!.getBoundingClientRect).mockReturnValue(
      DOMRect.fromRect({ x: 16, y: -500, width: 360.64, height: 196 }));
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector<HTMLElement>('#above')!.style.width).toBe('368px');
    expect(shadow.querySelector<HTMLElement>('#above')!.style.height).toBe('200px');
  });

  it('preserves content-box dimensions when padding contributes to its screen rectangle', () => {
    surface.querySelector<HTMLElement>('#above')!.style.padding = '8px 0';
    vi.mocked(surface.querySelector('#above')!.getBoundingClientRect).mockReturnValue(rect(-500, 216));
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector<HTMLElement>('#above')!.style.height).toBe('200px');
  });

  it('retains the ordinary copy path when content visibility is unavailable', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    surface.querySelector<HTMLElement>('#above [data-panel-scroll]')!.scrollTop = 77;
    const visual = createOutgoingVisual('theme'); visual.mount();
    expect(shadow.querySelector<HTMLElement>('#above')!.style.contentVisibility).toBe('');
    expect(shadow.querySelector<HTMLElement>('#above [data-panel-scroll]')!.scrollTop).toBe(77);
  });
});
