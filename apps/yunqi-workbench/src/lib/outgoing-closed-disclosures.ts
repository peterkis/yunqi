/** Remove only nonpainting native bodies after all source/copy mapping is done. */
export function pruneClosedDisclosureBodies(source: HTMLElement, mirrorFor: (node: Element) => Element) {
  if (typeof CSS === 'undefined' || !CSS.supports?.('content-visibility', 'hidden') ||
      !CSS.supports('selector(details::details-content)')) return;
  const bodies: Element[] = [];
  const mirrors: Element[] = [];
  for (const details of source.querySelectorAll<HTMLDetailsElement>('details:not([open])')) {
    if (details.closest('[hidden]') || bodies.some(body => body.contains(details))) continue;
    const summary = details.querySelector(':scope > summary');
    // Removing open alone is insufficient: native closing content remains
    // visible until the discrete content-visibility transition has finished.
    if (!summary || getComputedStyle(details, '::details-content').contentVisibility !== 'hidden') continue;
    for (const body of details.children) {
      if (body === summary) continue;
      bodies.push(body);
      mirrors.push(mirrorFor(body));
    }
  }
  // Preserve body roots, attributes and sibling positions for surrounding
  // selectors. Resolve every counterpart before changing a copied subtree.
  for (const mirror of mirrors) mirror.replaceChildren();
}
