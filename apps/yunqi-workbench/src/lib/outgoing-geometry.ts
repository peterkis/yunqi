/** Border rectangles retain used sizes only when coordinates are not scaled. */
export function createUnscaledCoordinateCheck(styleFor: (node: Element) => CSSStyleDeclaration) {
  const unscaled = new Map<Element, boolean>();
  function hasUnscaledCoordinates(node: Element): boolean {
    const cached = unscaled.get(node);
    if (cached !== undefined) return cached;
    const style = styleFor(node);
    const matrix = /^matrix\(([^)]+)\)$/.exec(style.transform)?.[1].split(',').map(Number);
    const translation = !style.transform || style.transform === 'none' ||
      (matrix?.length === 6 && matrix[0] === 1 && matrix[1] === 0 && matrix[2] === 0 && matrix[3] === 1);
    const identityScale = !style.scale || style.scale === 'none' || style.scale.split(/\s+/).every(value => Number(value) === 1);
    const identityRotation = !style.rotate || style.rotate === 'none' || /^0(deg|grad|rad|turn)?$/.test(style.rotate);
    const ordinaryZoom = !style.zoom || style.zoom === 'normal' || style.zoom === '1';
    const result = Boolean(translation && identityScale && identityRotation && ordinaryZoom &&
      (!node.parentElement || hasUnscaledCoordinates(node.parentElement)));
    unscaled.set(node, result);
    return result;
  }
  return hasUnscaledCoordinates;
}
