/** Read the native slot once, before cloning or freezing any of its children. */
export function captureDisclosurePaint(source: HTMLElement, freeze: boolean) {
  const shells = new Set<Element>();
  const transient = new Map<HTMLDetailsElement, CSSStyleDeclaration>();
  if (typeof CSS === 'undefined' || !CSS.supports?.('selector(details::details-content)')) return { shells, transient };
  const canOmit = CSS.supports('content-visibility', 'hidden');
  if (!canOmit && !freeze) return { shells, transient };

  const folded = new Set<Element>();
  const insideFold = (node: Element) => {
    if (!folded.size) return false;
    for (let parent: Element | null = node; parent && parent !== source; parent = parent.parentElement) {
      if (folded.has(parent)) return true;
    }
    return false;
  };
  const selector = freeze ? 'details' : 'details:not([open])';
  for (const details of source.querySelectorAll<HTMLDetailsElement>(selector)) {
    if (details.closest('[hidden]') || insideFold(details)) continue;
    const pseudo = getComputedStyle(details, '::details-content');
    // A closing body still paints after removal of open. Only the terminal
    // hidden slot can lose descendants, retaining its summary and body roots.
    if (!details.open && pseudo.contentVisibility === 'hidden') {
      const summary = details.querySelector(':scope > summary');
      for (const body of details.children) {
        if (body === summary) continue;
        folded.add(body);
        if (canOmit && summary) shells.add(body);
      }
    } else if (freeze) {
      const opacity = Number(pseudo.opacity);
      if (details.open ? opacity < 1 : pseudo.contentVisibility === 'visible' &&
          (opacity > 0 || parseFloat(pseudo.blockSize) > 0)) transient.set(details, pseudo);
    }
  }
  return { shells, transient };
}
