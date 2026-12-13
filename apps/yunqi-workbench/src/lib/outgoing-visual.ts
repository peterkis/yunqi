import { captureDisclosurePaint } from './outgoing-closed-disclosures';
import { createOutgoingGeometry } from './outgoing-geometry';
import { boundOutgoingLayout } from './outgoing-layout';
import { freezeNativeDisclosures } from './outgoing-native-disclosure';

// A short-lived paint-only copy. Its closed shadow tree isolates IDs, form
// controls and DOM queries from the live React tree. Shared local styles and
// bounded reading branches keep preparation limited to the visible picture.
const sheets = new WeakMap<CSSStyleSheet, CSSStyleSheet>();
const SCROLLERS = 'main, [data-panel-scroll], .birth-entry--sheet, textarea, select';
const HIDDEN_SESSION = '.retained-session[hidden]';
let sharedFreeze: CSSStyleSheet | undefined;

function freezeStyles(privateRules: boolean) {
  if (typeof CSSStyleSheet.prototype.replaceSync !== 'function') throw new Error('Cannot freeze outgoing styles');
  if (!privateRules && sharedFreeze) return sharedFreeze;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('*, *::before, *::after { animation: none !important; transition: none !important; pointer-events: none !important; } *::details-content { animation: none !important; transition: none !important; pointer-events: none !important; }');
  // Never let one capture's transient pseudo-element rules reach another.
  if (!privateRules) sharedFreeze = sheet;
  return sheet;
}

export function outgoingStylesPrepared(): boolean {
  return [...document.styleSheets].every(sheet => sheets.has(sheet));
}

function snapshotStyles() {
  return [...document.styleSheets].map(source => {
    let copy = sheets.get(source);
    if (!copy) {
      copy = new CSSStyleSheet();
      copy.replaceSync([...source.cssRules].map(rule => rule.cssText).join('\n'));
      sheets.set(source, copy);
    }
    return copy;
  });
}

// Prepare loaded styles after a frame, including styles arriving with lazy views.
export function prepareOutgoingStylesOnIdle(): () => void {
  if (typeof window.requestIdleCallback !== 'function'
    || typeof window.requestAnimationFrame !== 'function'
    || typeof CSSStyleSheet.prototype.replaceSync !== 'function') return () => {};
  let stopped = false;
  let frame: number | undefined;
  let idle: number | undefined;
  const schedule = () => {
    if (stopped || document.hidden || frame !== undefined || idle !== undefined || outgoingStylesPrepared()) return;
    frame = window.requestAnimationFrame(() => {
      frame = undefined;
      if (stopped) return;
      idle = window.requestIdleCallback(() => {
        idle = undefined;
        if (stopped || document.hidden) return;
        try { snapshotStyles(); } catch { /* Optional preparation cannot interrupt the live page. */ }
      });
    });
  };
  const isStylesheet = (node: unknown) => node instanceof HTMLLinkElement && node.relList.contains('stylesheet');
  const stylesheetLoaded = (event: Event) => {
    if (isStylesheet(event.target)) schedule();
  };
  const additions = typeof MutationObserver === 'function' ? new MutationObserver(records => {
    if (records.some(record => [...record.addedNodes].some(node => node instanceof HTMLStyleElement || isStylesheet(node)))) schedule();
  }) : undefined;
  additions?.observe(document.head, { childList: true });
  document.head.addEventListener('load', stylesheetLoaded, true);
  document.addEventListener('visibilitychange', schedule);
  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule, { once: true });
  return () => {
    stopped = true;
    additions?.disconnect();
    document.head.removeEventListener('load', stylesheetLoaded, true);
    document.removeEventListener('visibilitychange', schedule);
    window.removeEventListener('load', schedule);
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
}

function copyVisibleBranches(source: HTMLElement, shells: ReadonlySet<Element>, visibleRows?: readonly Element[]) {
  const mirrors = new Map<Element, Element>();
  const paths = new Set<Node>();
  for (const shell of shells) {
    for (let parent = shell.parentNode; parent; parent = parent.parentNode) {
      if (paths.has(parent)) break;
      paths.add(parent);
      if (parent === source) break;
    }
  }
  function clone(node: Node): Node {
    // Empty shells preserve sibling positions and ancestor selectors. Only
    // paths leading to an omitted body need JavaScript traversal; complete
    // visible branches still use the browser's native deep clone.
    if (node instanceof Element && shells.has(node)) return node.cloneNode(false);
    if (!paths.has(node)) return node.cloneNode(true);
    const mirror = node.cloneNode(false);
    for (const child of node.childNodes) mirror.appendChild(clone(child));
    return mirror;
  }
  const copy = (visibleRows ? source.cloneNode(false) : clone(source)) as HTMLElement;
  mirrors.set(source, copy);
  // A clipped answer list is rebased to the first visible row by its caller.
  // Its remaining row indices no longer correspond to the source indices.
  if (visibleRows) {
    for (const row of visibleRows) {
      if (row.parentElement !== source) throw new Error('Expected a direct child of the captured section');
      mirrors.set(row, copy.appendChild(clone(row)) as Element);
    }
  }
  // Resolve only requested nodes. A missing row or a shell ends the lookup
  // before any field, canvas, focus or animation state in it can be sampled.
  function mirrorFor<T extends Element>(node: T): T | undefined {
    if (shells.has(node)) return;
    const cached = mirrors.get(node);
    if (cached) return cached as T;
    const parent = node.parentElement;
    if (!parent || (visibleRows && parent === source)) return;
    const ancestor = mirrorFor(parent);
    if (!ancestor) return;
    let index = 0;
    for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) index++;
    const mirror = ancestor.children[index];
    mirrors.set(node, mirror);
    return mirror as T;
  }
  return { copy, mirrorFor };
}

function copiedFocus(source: HTMLElement, mirrorFor: (node: HTMLElement) => HTMLElement | undefined) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !source.contains(focused)) return;
  const mirror = mirrorFor(focused);
  return mirror && { focused, mirror };
}

export function createOutgoingVisual(scope: string) {
  const source = document.querySelector<HTMLElement>('.theme-root');
  if (!source) throw new Error('No workbench surface to decorate');
  const styles = snapshotStyles();
  // Read the old pane once while the source layout is stable. Its decorative
  // counterpart must fit the next reading viewport, even when fixed actions
  // make that viewport shorter; the independent route title stays outside it.
  const reading = scope === 'theme' ? null : source.querySelector<HTMLElement>('.panel-shell__content');
  const geometry = createOutgoingGeometry();
  const readingBounds = reading && geometry.rectFor(reading);
  const { shells, transient } = captureDisclosurePaint(source, source.dataset.motion === 'full');
  for (const session of source.querySelectorAll(HIDDEN_SESSION)) shells.add(session);
  const { copy, mirrorFor } = copyVisibleBranches(source, shells);
  const readingCopy = reading && mirrorFor(reading);
  // Share one animation snapshot between paint preservation and property freezing.
  const frozenEffects = document.getAnimations().flatMap(({ effect }) => {
    if (!(effect instanceof KeyframeEffect) || !(effect.target instanceof Element) || !source.contains(effect.target)) return [];
    const target = effect.target;
    const mirror = mirrorFor(target);
    return mirror ? [{ effect, target, pseudo: effect.pseudoElement, mirror: mirror as HTMLElement | SVGElement }] : [];
  });
  const host = document.createElement('div');
  host.dataset.motionOutgoing = scope;
  host.inert = true;
  host.setAttribute('aria-hidden', 'true');
  const picture = document.createElement('div');
  picture.dataset.motionPicture = '';
  const shadow = picture.attachShadow({ mode: 'closed' });
  const frozen = freezeStyles(transient.size > 0 || frozenEffects.some(({ pseudo }) => Boolean(pseudo)));
  shadow.adoptedStyleSheets = [...styles, frozen];

  // Keep the ancestor selectors (including the Windows shell) and layout, but
  // never clone siblings, scripts, event listeners or React component owners.
  let branch: Element = copy;
  for (let parent = source.parentElement; parent; parent = parent.parentElement) {
    const wrapper = parent.cloneNode(false) as HTMLElement;
    wrapper.removeAttribute('data-motion-phase');
    wrapper.removeAttribute('data-view-transition');
    wrapper.append(branch);
    branch = wrapper;
  }
  shadow.append(branch);
  host.append(picture);

  const skipped = [...boundOutgoingLayout(source, mirrorFor, frozenEffects.map(({ target }) => target), geometry)];
  const scrollers: { node: HTMLElement; top: number; left: number }[] = [];
  for (const node of source.querySelectorAll<HTMLElement>(SCROLLERS + ', input, canvas')) {
    const mirror = mirrorFor(node);
    if (!mirror) continue;
    if (node.matches(SCROLLERS) && !node.closest('[hidden], details:not([open])') &&
        !skipped.some(ancestor => ancestor.contains(node))) {
      scrollers.push({ node: mirror, top: node.scrollTop, left: node.scrollLeft });
    }
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement) {
      (mirror as typeof node).value = node.value;
      if (node instanceof HTMLInputElement && mirror instanceof HTMLInputElement) {
        mirror.checked = node.checked;
        mirror.indeterminate = node.indeterminate;
      }
    } else if (node instanceof HTMLCanvasElement && mirror instanceof HTMLCanvasElement) {
      mirror.getContext('2d')?.drawImage(node, 0, 0);
    }
  }
  // The inert copy cannot itself match :focus-visible. Preserve the one
  // currently focused control's ring while the live control keeps its focus.
  const focus = copiedFocus(source, mirrorFor);
  if (focus) {
    const computed = geometry.styleFor(focus.focused);
    for (const property of ['outline', 'outline-offset', 'box-shadow']) {
      focus.mirror.style.setProperty(property, computed.getPropertyValue(property), 'important');
    }
  }
  // Freeze the same captured effects, including paused and filling effects;
  // the remaining copy continues to use the shared stylesheet cache.
  let frozenId = 0;
  for (const { effect, target, mirror, pseudo } of frozenEffects) {
    const computed = pseudo ? getComputedStyle(target, pseudo) : geometry.styleFor(target);
    const properties = new Map<string, string>();
    for (const frame of effect.getKeyframes()) {
      for (const property of Object.keys(frame)) {
        if (['offset', 'computedOffset', 'easing', 'composite'].includes(property)) continue;
        const cssProperty = property.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
        if (properties.has(cssProperty)) continue;
        // An entering row can still be resizing inside the native details.
        // Rounding its used height through CSSOM moves every following line
        // by a layout unit. The border box is exact in unscaled coordinates.
        const exactHeight = !pseudo && (cssProperty === 'height' || cssProperty === 'block-size') &&
          target.hasAttribute('data-disclosure-panel') && computed.boxSizing === 'border-box' &&
          computed.writingMode === 'horizontal-tb' && geometry.hasUnscaledCoordinates(target);
        properties.set(cssProperty, exactHeight
          ? geometry.rectFor(target).height + 'px' : computed.getPropertyValue(cssProperty));
      }
    }
    if (pseudo) {
      // For example the outgoing year lives in ::before while its replacement
      // is still transparent. Freezing the host alone would erase that text.
      const id = mirror.getAttribute('data-motion-frozen') ?? String(frozenId++);
      mirror.setAttribute('data-motion-frozen', id);
      const declarations = [...properties].map(([property, value]) => `${property}:${value}!important`).join(';');
      frozen.insertRule(`[data-motion-frozen="${id}"]${pseudo}{${declarations}}`, frozen.cssRules.length);
    } else {
      for (const [property, value] of properties) mirror.style.setProperty(property, value, 'important');
    }
  }

  freezeNativeDisclosures(transient, mirrorFor, frozen, geometry);

  if (scope !== 'theme') {
    (branch as HTMLElement).style.visibility = 'hidden';
    copy.style.visibility = 'hidden';
    const main = readingCopy;
    if (main) {
      main.style.visibility = 'visible';
      if (scope === 'navigation' && main.closest('.panel-shell[data-header-glass]')) {
        main.style.clipPath = 'inset(var(--panel-covered-top, 0px) 0 0)';
      }
    }
    if (scope === 'navigation') {
      const title = copy.querySelector<HTMLElement>('.panel-shell__drilldown .ds-panel-header__text');
      if (title) title.style.visibility = 'visible';
    }
  }

  return { host, picture, constrainReadingViewport(top: number, bottom: number) {
    if (!readingCopy || !readingBounds) return;
    readingCopy.style.clipPath = `inset(${Math.max(0, top - readingBounds.top)}px 0 ${Math.max(0, readingBounds.bottom - bottom)}px 0)`;
  }, mount() {
    document.body.append(host);
    // Fresh ordinary copies already start at zero; avoid layout-flushing
    // writes for those axes. Native controls may scroll during value setup,
    // so restore both axes after attachment even when their snapshot is zero.
    for (const { node, top, left } of scrollers) {
      const nativeControl = node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement;
      if (nativeControl || top !== 0) node.scrollTop = top;
      if (nativeControl || left !== 0) node.scrollLeft = left;
    }
  } };
}

/** Clone one measured section inside its theme and container-query ancestry. */
export function createOutgoingSectionVisual(scope: string, source: HTMLElement, bounds: DOMRectReadOnly, viewport: DOMRectReadOnly,
  visibleRows?: readonly Element[]) {
  const theme = source.closest('.theme-root');
  const panel = source.closest<HTMLElement>('.panel-shell');
  if (!theme || !panel) throw new Error('No workbench section to decorate');

  const host = document.createElement('div');
  host.dataset.motionOutgoing = scope;
  host.inert = true;
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, { inset: `${viewport.top}px auto auto ${viewport.left}px`, width: `${viewport.width}px`, height: `${viewport.height}px` });
  const picture = document.createElement('div');
  picture.dataset.motionPicture = '';
  const shadow = picture.attachShadow({ mode: 'closed' });
  shadow.adoptedStyleSheets = [...snapshotStyles(), freezeStyles(false)];

  const scrollport = source.matches('.panel-shell__content');
  const shells = scrollport ? captureDisclosurePaint(source, false).shells : new Set<Element>();
  if (scrollport) for (const session of source.querySelectorAll(HIDDEN_SESSION)) shells.add(session);
  const { copy, mirrorFor } = copyVisibleBranches(source, shells, visibleRows);
  Object.assign(copy.style, { position: 'absolute', left: `${bounds.left - viewport.left}px`, top: `${bounds.top - viewport.top}px`, width: `${bounds.width}px` });
  const scrollTop = scrollport ? source.scrollTop : 0;
  const scrollLeft = scrollport ? source.scrollLeft : 0;
  const focus = copiedFocus(source, mirrorFor);
  if (focus?.focused.matches(':focus-visible')) {
    const style = getComputedStyle(focus.focused);
    focus.mirror.style.outline = style.outline;
    focus.mirror.style.outlineOffset = style.outlineOffset;
  }
  if (scrollport) {
    // Keep the scrollport's own box independent of the cloned shell slots.
    Object.assign(copy.style, { height: `${bounds.height}px`, margin: '0' });
  }
  let branch = copy;
  for (let parent = source.parentElement; parent; parent = parent.parentElement) {
    const wrapper = parent.cloneNode(false) as HTMLElement;
    if (parent === panel) {
      Object.assign(wrapper.style, { width: `${viewport.width}px`, background: 'none', boxShadow: 'none' });
    } else wrapper.style.display = 'contents';
    wrapper.append(branch);
    branch = wrapper;
    if (parent === theme) break;
  }
  shadow.append(branch);
  host.append(picture);
  const restoreScroll = () => {
    if (scrollTop !== 0) copy.scrollTop = scrollTop;
    if (scrollLeft !== 0) copy.scrollLeft = scrollLeft;
  };
  return { host, picture, copy, restoreScroll, mount() { document.body.append(host); restoreScroll(); } };
}
