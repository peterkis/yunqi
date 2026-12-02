import { createUnscaledCoordinateCheck } from './outgoing-geometry';

type StyleReader = (node: Element) => CSSStyleDeclaration;
type TypedStyleElement = Element & {
  computedStyleMap?: () => { get(property: string): { toString(): string } | undefined };
};

function cachedStyles(pseudo?: string): StyleReader {
  const styles = new Map<Element, CSSStyleDeclaration>();
  return node => {
    let style = styles.get(node);
    if (!style) { style = getComputedStyle(node, pseudo); styles.set(node, style); }
    return style;
  };
}

const zero = (style: CSSStyleDeclaration, properties: readonly string[]) =>
  properties.every(property => parseFloat(style.getPropertyValue(property)) === 0);
const margins = ['margin-top', 'margin-bottom'];
const edges = ['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'];
const normalFlow = (style: CSSStyleDeclaration) => style.position === 'static' && style.getPropertyValue('float') === 'none';
const ordinaryBlock = (style: CSSStyleDeclaration) => /^(block|flow-root)$/.test(style.display);

function autoHeight(node: Element): boolean {
  // Resolved CSSOM height is a rounded used length, even for height:auto.
  // Typed OM can prove the keyword without reconstructing it from that length.
  return (node as TypedStyleElement).computedStyleMap?.().get('height')?.toString() === 'auto';
}

function containsBoundaryMargin(node: Element, side: 'top' | 'bottom', styleFor: StyleReader): boolean {
  const style = styleFor(node);
  if (/^(flow-root|flex|grid|inline-block|inline-flex|inline-grid)$/.test(style.display) ||
      /^(auto|scroll|hidden)$/.test(style.overflowY)) return true;
  if (parseFloat(style.getPropertyValue(`padding-${side}`)) > 0 ||
      parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0) return true;
  const contents = [...node.childNodes].filter(child => child instanceof Element ||
    (child.nodeType === Node.TEXT_NODE && Boolean(child.textContent?.trim())));
  const boundary = side === 'top' ? contents[0] : contents.at(-1);
  return boundary?.nodeType === Node.TEXT_NODE;
}

function hasSafeFlow(details: HTMLDetailsElement, summary: Element, styleFor: StyleReader, pseudo: CSSStyleDeclaration): boolean {
  const style = styleFor(details);
  const trigger = styleFor(summary);
  if (!ordinaryBlock(style) || !normalFlow(style) || !normalFlow(trigger) ||
      !/^(block|flow-root|flex|grid|list-item)$/.test(trigger.display) ||
      style.writingMode !== 'horizontal-tb' || trigger.writingMode !== 'horizontal-tb' ||
      pseudo.writingMode !== 'horizontal-tb' || pseudo.display !== 'block' || !normalFlow(pseudo) ||
      !zero(style, edges) || !zero(trigger, margins) || !zero(pseudo, [...margins, ...edges]) ||
      !zero(style, ['min-height']) || style.maxHeight !== 'none' ||
      !zero(pseudo, ['min-height']) || pseudo.maxHeight !== 'none' ||
      (style.contain && style.contain !== 'none') || !autoHeight(details)) return false;
  if (['aspect-ratio', 'container-type'].some(property => {
    const value = style.getPropertyValue(property);
    return value && value !== 'auto' && value !== 'normal';
  })) return false;
  const parent = details.parentElement;
  if (parent && /^(inline-)?(flex|grid|table)/.test(styleFor(parent).display)) return false;
  for (const node of [details, summary]) {
    for (const name of ['::before', '::after']) {
      const content = getComputedStyle(node, name).content;
      if (content && content !== 'none' && content !== 'normal') return false;
    }
  }
  if ([...details.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) return false;
  const contents = [...details.children].filter(node => node !== summary && !node.hasAttribute('hidden'))
    .filter(node => styleFor(node).display !== 'none');
  if (contents.some(node => node.tagName === 'SUMMARY' || !normalFlow(styleFor(node)) ||
      !zero(styleFor(node), margins))) return false;
  return contents.length === 0 || (containsBoundaryMargin(contents[0], 'top', styleFor) &&
    containsBoundaryMargin(contents.at(-1)!, 'bottom', styleFor));
}

/** Native details animates on an internal UA slot omitted by getAnimations. */
export function freezeNativeDisclosures(source: HTMLElement, mirrorFor: (node: Element) => Element, frozen: CSSStyleSheet) {
  if (source.dataset.motion !== 'full' || typeof CSS === 'undefined' ||
      !CSS.supports?.('selector(details::details-content)')) return;
  const styleFor = cachedStyles();
  const pseudoFor = cachedStyles('::details-content');
  const unscaled = createUnscaledCoordinateCheck(styleFor);
  let id = 0;
  for (const details of source.querySelectorAll('details')) {
    if (details.closest('[hidden]')) continue;
    let folded = false;
    for (let parent = details.parentElement; parent && parent !== source; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement && !parent.open && pseudoFor(parent).contentVisibility === 'hidden') {
        folded = true; break;
      }
    }
    if (folded) continue;
    const pseudo = pseudoFor(details);
    const opacity = Number(pseudo.opacity);
    const transient = details.open ? opacity < 1 : pseudo.contentVisibility === 'visible' &&
      (opacity > 0 || parseFloat(pseudo.blockSize) > 0);
    if (!transient) continue;
    const summary = details.firstElementChild;
    const refuse = () => { throw new Error('Cannot capture a transient native disclosure exactly'); };
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1 ||
        !['visible', 'hidden'].includes(pseudo.contentVisibility) || summary?.tagName !== 'SUMMARY' ||
        !hasSafeFlow(details, summary, styleFor, pseudo) || !unscaled(details) || !unscaled(summary) ||
        details.getClientRects().length !== 1 || summary.getClientRects().length !== 1) refuse();
    const box = details.getBoundingClientRect();
    const trigger = summary!.getBoundingClientRect();
    const height = box.height - trigger.height;
    if (!Number.isFinite(height) || height < 0 || box.width <= 0 || trigger.height <= 0 || box.top !== trigger.top) refuse();
    const mirror = mirrorFor(details);
    mirror.setAttribute('data-motion-frozen-details', String(id++));
    // Zero edges and contained boundary margins make the two exact rectangles
    // sufficient. Never round-trip the pseudo's serialized CSSOM block-size.
    frozen.insertRule(`[data-motion-frozen-details="${id - 1}"]::details-content{block-size:${height}px!important;opacity:${pseudo.opacity}!important;content-visibility:${pseudo.contentVisibility}!important}`, frozen.cssRules.length);
  }
}
