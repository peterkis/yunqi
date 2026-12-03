import { createUnscaledCoordinateCheck } from './outgoing-geometry';

// Bound layout in a paint-only copy while preserving the original flow sizes.
// The live tree is read only; hidden sessions and folded bodies are never walked.
const PAINT_GUARD = 64;
const READING_REGIONS = 'main, [data-panel-scroll], .birth-entry--sheet';

function childrenInPaint(node: Element): Element[] {
  if (node instanceof HTMLDetailsElement && !node.open) {
    const summary = node.querySelector(':scope > summary');
    return summary ? [summary] : [];
  }
  return [...node.children].filter(child => !child.hasAttribute('hidden'));
}

// A shallow single line offers little descendant layout to skip, while paint
// containment can still change how its visible siblings are rasterized.
function isSingleLineLeafBranch(node: HTMLElement, rect: DOMRect, style: CSSStyleDeclaration): boolean {
  if (node.childElementCount > 2 || [...node.children].some(child => child.childElementCount > 0)) return false;
  const lineHeight = parseFloat(style.lineHeight);
  if (!Number.isFinite(lineHeight) || lineHeight <= 0) return false;
  const insets = ['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width']
    .reduce((sum, property) => sum + (parseFloat(style.getPropertyValue(property)) || 0), 0);
  return Math.ceil(rect.height) <= Math.ceil(lineHeight + insets);
}

export function boundOutgoingLayout(source: HTMLElement, mirrorFor: (node: Element) => HTMLElement,
  frozenTargets: readonly Element[]): ReadonlySet<Element> {
  const skipped = new Set<Element>();
  const preserved = new Set<Element>();
  if (typeof CSS === 'undefined' || !CSS.supports?.('content-visibility', 'hidden')) return skipped;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const bounds = new Map<Element, DOMRect>();
  const styles = new Map<Element, CSSStyleDeclaration>();
  const visited = new Set<Element>();
  const rectFor = (node: Element) => {
    let rect = bounds.get(node);
    if (!rect) { rect = node.getBoundingClientRect(); bounds.set(node, rect); }
    return rect;
  };
  const styleFor = (node: Element) => {
    let style = styles.get(node);
    if (!style) { style = getComputedStyle(node); styles.set(node, style); }
    return style;
  };
  const hasUnscaledCoordinates = createUnscaledCoordinateCheck(styleFor);
  const intersects = (rect: DOMRect) => rect.width > 0 && rect.height > 0 &&
    rect.bottom >= -PAINT_GUARD && rect.top <= height + PAINT_GUARD &&
    rect.right >= -PAINT_GUARD && rect.left <= width + PAINT_GUARD;
  const hasVisibleDescendant = (node: Element): boolean => childrenInPaint(node).some(child =>
    intersects(rectFor(child)) || hasVisibleDescendant(child));
  function visit(node: Element) {
    if (visited.has(node) || node.hasAttribute('hidden')) return;
    visited.add(node);
    const rect = rectFor(node);
    if (rect.width > 0 && rect.height > 0) {
      // A complete visible branch needs neither containment nor a per-node walk.
      // Nested scrollers are visited independently below.
      if (rect.top >= -PAINT_GUARD && rect.bottom <= height + PAINT_GUARD &&
          rect.left >= -PAINT_GUARD && rect.right <= width + PAINT_GUARD) return;
      const offscreen = !intersects(rect);
      if (offscreen && frozenTargets.some(target => node.contains(target) || target.contains(node))) {
        // Removing offscreen frozen paint can change visible siblings' rasterization.
        // Keep this entire branch, including any nested reading regions.
        preserved.add(node);
        return;
      }
      if (offscreen && node instanceof HTMLElement) {
        const style = styleFor(node);
        if (isSingleLineLeafBranch(node, rect, style)) return;
        const parentDisplay = node.parentElement ? styleFor(node.parentElement).display : '';
        // Ordinary block wrappers can collapse child margins through their edges.
        // Grid/flex boxes and their items already isolate that margin behaviour.
        const isolated = /^(inline-)?(grid|flex)$/.test(style.display) ||
          /^(inline-)?(grid|flex)$/.test(parentDisplay) || style.display === 'flow-root';
        const exactBox = style.boxSizing === 'border-box' ||
          ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
            'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth']
            .every(property => !parseFloat(style[property as keyof CSSStyleDeclaration] as string));
        if (isolated && exactBox && hasUnscaledCoordinates(node) && !hasVisibleDescendant(node)) {
          const mirror = mirrorFor(node);
          for (const axis of ['width', 'height'] as const) {
            // CSSOM dimensions are rounded strings; writing them back can lose
            // a layout unit. Unscaled border rectangles retain the exact size.
            const size = `${rect[axis]}px`;
            // Lock both intrinsic limits too: containment must not redistribute
            // a flex line or grid track before the old scroll offset is restored.
            for (const property of [axis, 'min-' + axis, 'max-' + axis]) {
              mirror.style.setProperty(property, size, 'important');
            }
          }
          mirror.style.setProperty('content-visibility', 'hidden', 'important');
          skipped.add(node);
          return;
        }
      }
    }
    for (const child of childrenInPaint(node)) visit(child);
  }
  for (const region of source.querySelectorAll(READING_REGIONS)) {
    if (region.closest('[hidden], details:not([open])') ||
        frozenTargets.some(target => target.contains(region)) ||
        [...skipped, ...preserved].some(node => node.contains(region))) continue;
    for (const child of childrenInPaint(region)) visit(child);
  }
  return skipped;
}
