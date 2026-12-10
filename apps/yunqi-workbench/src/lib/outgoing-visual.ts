import { pruneClosedDisclosureBodies } from './outgoing-closed-disclosures';
import { boundOutgoingLayout } from './outgoing-layout';
import { freezeNativeDisclosures } from './outgoing-native-disclosure';

// A short-lived paint-only copy. Its closed shadow tree isolates IDs, form
// controls and DOM queries from the live React tree. Shared local styles and
// bounded reading branches keep preparation limited to the visible picture.
const sheets = new WeakMap<CSSStyleSheet, CSSStyleSheet>();
const SCROLLERS = 'main, [data-panel-scroll], .birth-entry--sheet, textarea, select';
const HIDDEN_SESSION = '.retained-session[hidden]';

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

function counterpart(source: Element, copy: Element, node: Element): Element {
  if (node === source) return copy;
  const indexes: number[] = [];
  for (let child = node; child !== source;) {
    const parent = child.parentElement!;
    indexes.push([...parent.children].indexOf(child));
    child = parent;
  }
  return indexes.reverse().reduce((parent, index) => parent.children[index], copy);
}

function copyVisibleSessions(source: HTMLElement): HTMLElement {
  const hidden = new Set(source.querySelectorAll(HIDDEN_SESSION));
  const paths = new Set<Node>();
  for (const session of hidden) {
    for (let parent = session.parentNode; parent; parent = parent.parentNode) {
      if (paths.has(parent)) break;
      paths.add(parent);
      if (parent === source) break;
    }
  }
  function copy(node: Node): Node {
    // Empty shells preserve sibling positions and ancestor selectors. Only
    // paths leading to an omitted body need JavaScript traversal; complete
    // visible branches still use the browser's native deep clone.
    if (node instanceof Element && hidden.has(node)) return node.cloneNode(false);
    if (!paths.has(node)) return node.cloneNode(true);
    const mirror = node.cloneNode(false);
    for (const child of node.childNodes) mirror.appendChild(copy(child));
    return mirror;
  }
  return copy(source) as HTMLElement;
}

export function createOutgoingVisual(scope: string) {
  const source = document.querySelector<HTMLElement>('.theme-root');
  if (!source) throw new Error('No workbench surface to decorate');
  const styles = snapshotStyles();
  // Read the old pane once while the source layout is stable. Its decorative
  // counterpart must fit the next reading viewport, even when fixed actions
  // make that viewport shorter; the independent route title stays outside it.
  const reading = scope === 'theme' ? null : source.querySelector<HTMLElement>('.panel-shell__content');
  const readingBounds = reading?.getBoundingClientRect();
  const copy = copyVisibleSessions(source);
  const readingCopy = reading ? counterpart(source, copy, reading) as HTMLElement : undefined;
  const host = document.createElement('div');
  host.dataset.motionOutgoing = scope;
  host.inert = true;
  host.setAttribute('aria-hidden', 'true');
  const picture = document.createElement('div');
  picture.dataset.motionPicture = '';
  const shadow = picture.attachShadow({ mode: 'closed' });
  const frozen = new CSSStyleSheet();
  frozen.replaceSync('*, *::before, *::after { animation: none !important; transition: none !important; pointer-events: none !important; } *::details-content { animation: none !important; transition: none !important; pointer-events: none !important; }');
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

  // Share one animation snapshot between paint preservation and property freezing.
  const frozenEffects = document.getAnimations().map(animation => animation.effect)
    .filter((effect): effect is KeyframeEffect & { target: Element } =>
      effect instanceof KeyframeEffect && effect.target instanceof Element &&
      source.contains(effect.target) && !effect.target.closest(HIDDEN_SESSION));
  const skipped = boundOutgoingLayout(source, node => counterpart(source, copy, node) as HTMLElement,
    frozenEffects.map(effect => effect.target));
  const scrollers = [...source.querySelectorAll<HTMLElement>(SCROLLERS)]
    .filter(node => !node.closest('[hidden], details:not([open])') &&
      ![...skipped].some(ancestor => ancestor.contains(node)))
    .map(node => ({ node: counterpart(source, copy, node) as HTMLElement, top: node.scrollTop, left: node.scrollLeft }));
  for (const field of source.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select')) {
    if (field.closest(HIDDEN_SESSION)) continue;
    const mirror = counterpart(source, copy, field) as typeof field;
    mirror.value = field.value;
    if (field instanceof HTMLInputElement && mirror instanceof HTMLInputElement) {
      mirror.checked = field.checked;
      mirror.indeterminate = field.indeterminate;
    }
  }
  for (const canvas of source.querySelectorAll('canvas')) {
    if (canvas.closest(HIDDEN_SESSION)) continue;
    const mirror = counterpart(source, copy, canvas) as HTMLCanvasElement;
    mirror.getContext('2d')?.drawImage(canvas, 0, 0);
  }
  // The inert copy cannot itself match :focus-visible. Preserve the one
  // currently focused control's ring while the live control keeps its focus.
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && source.contains(focused) && !focused.closest(HIDDEN_SESSION)) {
    const mirror = counterpart(source, copy, focused) as HTMLElement;
    const computed = getComputedStyle(focused);
    for (const property of ['outline', 'outline-offset', 'box-shadow']) {
      mirror.style.setProperty(property, computed.getPropertyValue(property), 'important');
    }
  }
  // Freeze the same captured effects, including paused and filling effects;
  // the remaining copy continues to use the shared stylesheet cache.
  let frozenId = 0;
  for (const effect of frozenEffects) {
    const mirror = counterpart(source, copy, effect.target) as HTMLElement | SVGElement;
    const pseudo = effect.pseudoElement;
    const computed = getComputedStyle(effect.target, pseudo);
    const properties = new Map<string, string>();
    for (const frame of effect.getKeyframes()) {
      for (const property of Object.keys(frame)) {
        if (['offset', 'computedOffset', 'easing', 'composite'].includes(property)) continue;
        const cssProperty = property.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
        properties.set(cssProperty, computed.getPropertyValue(cssProperty));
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

  freezeNativeDisclosures(source, node => counterpart(source, copy, node), frozen);

  if (scope !== 'theme') {
    (branch as HTMLElement).style.visibility = 'hidden';
    copy.style.visibility = 'hidden';
    const main = copy.querySelector<HTMLElement>('.panel-shell__content');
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

  pruneClosedDisclosureBodies(source, node => counterpart(source, copy, node));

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

let sectionFreeze: CSSStyleSheet | undefined;

/** Clone one measured section inside its theme and container-query ancestry. */
export function createOutgoingSectionVisual(scope: string, source: HTMLElement, bounds: DOMRectReadOnly, viewport: DOMRectReadOnly) {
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
  if (!sectionFreeze) {
    sectionFreeze = new CSSStyleSheet();
    sectionFreeze.replaceSync('*, *::before, *::after { animation: none !important; transition: none !important; pointer-events: none !important; } *::details-content { animation: none !important; transition: none !important; pointer-events: none !important; }');
  }
  shadow.adoptedStyleSheets = [...snapshotStyles(), sectionFreeze];

  const scrollport = source.matches('.panel-shell__content');
  const copy = scrollport ? copyVisibleSessions(source) : source.cloneNode(true) as HTMLElement;
  Object.assign(copy.style, { position: 'absolute', left: `${bounds.left - viewport.left}px`, top: `${bounds.top - viewport.top}px`, width: `${bounds.width}px` });
  const scrollTop = source.scrollTop;
  const scrollLeft = source.scrollLeft;
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && source.contains(focused) && focused.matches(':focus-visible')) {
    const mirror = counterpart(source, copy, focused) as HTMLElement;
    const style = getComputedStyle(focused);
    mirror.style.outline = style.outline;
    mirror.style.outlineOffset = style.outlineOffset;
  }
  if (scrollport) {
    // Keep the scrollport's own box independent of the cloned shell slots.
    Object.assign(copy.style, { height: `${bounds.height}px`, margin: '0' });
    pruneClosedDisclosureBodies(source, node => counterpart(source, copy, node));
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
    if (scrollport && scrollTop !== 0) copy.scrollTop = scrollTop;
    if (scrollport && scrollLeft !== 0) copy.scrollLeft = scrollLeft;
  };
  return { host, picture, copy, restoreScroll, mount() { document.body.append(host); restoreScroll(); } };
}
