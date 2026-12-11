import { expect, waitForAnimations } from './fixtures.mjs';
import { ambientLoopRules, expectFusionLoops } from './fusion-motion-helpers.mjs';

export const expectedMotionLevel = mode => mode === 'missing-transition' ? 'reduced' : mode;

export function themeClipGeometry(clip) {
  if (clip.startsWith('circle(')) {
    const [, radius, x, y] = clip.match(/^circle\((\S+)px at (\S+)px (\S+)px\)$/);
    return { radius: Number(radius), x: Number(x), y: Number(y) };
  }
  // The hole starts at the leftmost point, then its first curve ends at the top.
  const [, centerY, centerX, top] = clip.match(/^path\(evenodd, ".*Z M \S+ (\S+) C (?:\S+ ){4}(\S+) (\S+) /);
  return { radius: Number(centerY) - Number(top), x: Number(centerX), y: Number(centerY) };
}

/** Literal user-facing copy oracle, independent of the production mapper. */
export async function expectMotionCopy(page, { level, reason, engine }) {
  const labels = { full: '标准', reduced: '精简', off: '关闭' };
  const reasons = { manual: '手动选择', system: '系统减少动态效果', url: 'URL 参数',
    'forced-colors': '高对比度', 'no-has': '内核过旧', 'no-view-transition': '缺视图过渡',
    'frame-idle': '空闲帧率偏低', 'frame-in-flight': '动画中帧率偏低', default: '默认' };
  const more = page.getByRole('navigation', { name: '更多运气分析', exact: true });
  for (const label of ['动效设置', '计算说明与版本']) {
    const summary = more.getByText(label, { exact: true });
    if (!await summary.evaluate(element => element.closest('details').open)) await summary.click();
  }
  const prefix = reason === 'manual' ? '已手动选择' : '自动跟随系统与设备能力';
  await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', level);
  await expect(more.locator('.motion-settings p')).toHaveText([
    `${prefix}，当前：${labels[level]}（原因：${reasons[reason]}）`,
    ...(reason === 'system' ? ['选择“标准”可在本应用启用平滑滚轮和完整动效。'] : []),
  ]);
  const trace = more.getByRole('region', { name: '追溯信息', exact: true });
  const line = trace.locator('p').filter({ hasText: /^动效 / });
  await expect(line).toHaveCount(1);
  await expect(line).toBeVisible();
  await expect(line).toHaveText(`动效 ${labels[level]} · ${reason} · ${engine}`);
}

/** Test-only interaction stopwatch, never a source of application time. Start
 * on the actual mouse/keyboard click, excluding Playwright's actionability wait. */
export async function observeOffAction(page, trigger, ready) {
  await page.evaluate(({ trigger, ready }) => {
    window.motionActionTime = new Promise(resolve => {
      const start = event => {
        if (!event.target.closest(trigger)) return;
        document.removeEventListener('click', start, true);
        const began = performance.now();
        const observer = new MutationObserver(check);
        const timer = setTimeout(() => finish(Number.POSITIVE_INFINITY), 290);
        function finish(value) { clearTimeout(timer); observer.disconnect(); resolve(value); }
        function check() {
          const target = document.querySelector(ready);
          if (target && document.activeElement === target) finish(performance.now() - began);
        }
        observer.observe(document.body, { attributes: true, childList: true, subtree: true });
        queueMicrotask(check);
      };
      document.addEventListener('click', start, true);
    });
  }, { trigger, ready });
}

export async function expectTransitionDuration(page, target) {
  const level = await page.locator('.theme-root').getAttribute('data-motion');
  await expect(target).toHaveCSS('transition-duration', { full: '0.18s', reduced: '0.12s', off: '0s' }[level]);
}

// Segment labels keep three color transitions; their sibling indicator owns the spring.
// Scale-option buttons also press, while their key badges animate their shadow.
export const foundationControlTransitions = [
  ['.ds-segmented-nav__link', null],
  ['.ds-segmented-control > button', null],
  ['.ds-scale-option', 'transform'],
  ['.ds-scale-option__key', 'box-shadow'],
];

export async function expectControlTransitions(page, target, fullOnlyProperty) {
  const level = await page.locator('.theme-root').getAttribute('data-motion');
  const properties = ['background-color', 'border-color', 'color'];
  if (level === 'full' && fullOnlyProperty) properties.push(fullOnlyProperty);
  const expectedProperties = level === 'off' ? ['none'] : properties.sort();
  await expect.poll(() => target.evaluate(element => {
    const style = getComputedStyle(element);
    return {
      properties: style.transitionProperty.split(',').map(value => value.trim()).sort(),
      durations: style.transitionDuration.split(',').map(value => value.trim()),
    };
  })).toEqual({
    properties: expectedProperties,
    durations: expectedProperties.map(() => level === 'off' ? '0s' : '0.12s'),
  });
}

export async function expectMotionDurations(page, testInfo, name = 'motion-durations') {
  const fusionLoops = await expectFusionLoops(page);
  const snapshot = await page.evaluate(({ loopRules }) => {
    const level = document.querySelector('.theme-root').dataset.motion;
    const allowed = ['opacity', 'color', 'background-color', 'border-color'];
    const samples = [];
    const illegalReduced = [];
    const cssOverBudget = [];
    const budget = { full: 320, reduced: 120, off: 0 }[level];
    const markedLoop = (target, pseudo, name, iterations, duration) => !pseudo && Object.hasOwn(loopRules, name) &&
      target?.matches?.(loopRules[name].selector) && iterations === Infinity && duration === loopRules[name].duration;
    // Full-duration component effects are scoped to their exact targets and properties.
    const notchProperties = new Set(['width', 'height', 'border-radius',
      'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius']);
    const answerColors = new Set(['color', 'background-color', 'backgroundColor', 'border-color',
      'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
      'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor']);
    const answerFaceEffects = new Set([...answerColors, 'transform', 'opacity', 'boxShadow', 'box-shadow']);
    function notchBudget(target, pseudo, properties) {
      if (pseudo || !target?.matches?.('.yqt-notch') || !properties.length
        || !properties.every(property => notchProperties.has(property))) return undefined;
      if (target.dataset.notchMotion === 'standard' && level === 'full') return { duration: 500, end: 520 };
      if (target.dataset.notchMotion === 'light' && level === 'reduced') return { duration: 320, end: 320 };
      return undefined;
    }
    function componentBudget(target, pseudo, properties, animationName) {
      if (level === 'full' && pseudo === '::before' && target?.matches?.('.current-stage-marker[data-marked]') &&
          properties.length === 1 && ['clip-path', 'clipPath'].includes(properties[0])) return { duration: 800, end: 800 };
      if (level !== 'off' && !pseudo && target?.matches?.('.panel-shell__tabs') && properties.length === 1 && properties[0] === 'opacity') {
        return { duration: 300, end: 300 };
      }
      if (level !== 'off' && !animationName && properties.length && target?.closest?.('.panel-shell[data-footer-scroll-transition]')) {
        const footerProperties = ['margin-block-start', 'marginTop', 'opacity', 'clip-path', 'clipPath'];
        if (level === 'full') footerProperties.push('transform');
        if (!pseudo && target.matches('.panel-shell > .panel-shell__footer') &&
            properties.every(key => footerProperties.includes(key))) return { duration: 300, end: 300 };
        if (pseudo === '::after' && target.matches(':is(.panel-shell__content:not(:has([data-panel-scroll])), [data-panel-scroll]):not([data-back-to-top-clearance])') &&
            properties.length === 1 && ['block-size', 'height'].includes(properties[0])) return { duration: 300, end: 300 };
      }
      if (level === 'full' && !pseudo && target?.matches?.('[data-motion-picture]') && properties.length) {
        if (!animationName && target.matches('[data-motion-outgoing="shared-axis"] > [data-motion-picture]') &&
          properties.every(key => ['transform', 'opacity'].includes(key))) return { duration: 480, end: 480 };
        if (animationName === 'theme-circle-reveal'
          && properties.every(key => key === 'clipPath')) return { duration: 600, end: 600 };
        if (animationName === 'workbench-slide-out'
          && properties.every(key => ['opacity', 'translate', 'transform'].includes(key))) return { duration: 400, end: 400 };
      }
      if (level === 'full' && !pseudo && properties.length) {
        if (!animationName && target?.matches?.('.panel-back-to-top') &&
            properties.every(key => ['opacity', 'transform', 'visibility'].includes(key))) return { duration: 380, end: 380 };
        if (!animationName && target?.matches?.('.panel-back-to-top__liquid') &&
            properties.every(key => key === 'transform')) return { duration: 420, end: 420 };
        // The attachment's 2.8× timing applies only to the questionnaire's painted parts.
        if (!animationName) {
          if (target?.matches?.('.constitution-question-screen :is(.constitution-question-number, .constitution-question-title)') &&
              properties.every(key => ['opacity', 'transform'].includes(key))) return { duration: 728, end: 728 };
          if (target?.matches?.('.constitution-answer-options > .constitution-answer-backdrop') &&
              properties.every(key => ['opacity', 'transform', 'height'].includes(key))) return { duration: 672, end: 672 };
          if (target?.matches?.('.constitution-answer-options .ds-scale-option__face') &&
              properties.every(key => answerFaceEffects.has(key))) return { duration: 560, end: 560 };
          if (target?.matches?.('.constitution-answer-options :is(.ds-scale-option__key, .ds-scale-option__label, .ds-scale-option__description, .ds-scale-option__degree > span)') &&
              properties.every(key => answerColors.has(key))) return { duration: 504, end: 504 };
        }
        if (target?.matches?.('.constitution-answer-options .ds-scale-option__degree > [data-filled="true"]') &&
            animationName === 'constitution-dot-hover' && properties.every(key => key === 'transform')) return { duration: 896, end: 1120 };
        if (target?.matches?.('.panel-shell__content') && animationName === 'workbench-slide-in' &&
            properties.every(key => ['opacity', 'translate'].includes(key))) return { duration: 400, end: 400 };
        const sheet = target?.closest?.('.birth-edit-sheet');
        if (sheet && ((target === sheet && properties.every(key => ['display', 'overlay'].includes(key)))
          || (target.matches('.birth-edit-sheet > .birth-sheet__panel') && properties.length === 1 && properties[0] === 'transform')
          || (target.matches('.birth-edit-sheet > .birth-sheet__scrim') && properties.length === 1 && properties[0] === 'opacity'))) {
          return sheet.open ? { duration: 400, end: 450 } : { duration: 600, end: 600 };
        }
      }
      return notchBudget(target, pseudo, properties);
    }
    const timelines = document.getAnimations().map(animation => {
      const timing = animation.effect?.getTiming();
      const end = animation.effect?.getComputedTiming().endTime;
      const properties = [...new Set((animation.effect?.getKeyframes() ?? []).flatMap(frame => Object.keys(frame)))].filter(key => !['offset', 'computedOffset', 'easing', 'composite'].includes(key));
      const target = animation.effect?.target;
      // SVG.className is an SVGAnimatedString and serializes as {}. Preserve
      // the actual element and property when a live downgrade leaves motion.
      return { target: target?.getAttribute?.('class'), tag: target?.tagName, id: target?.id, pseudo: animation.effect?.pseudoElement,
        ambientLoop: animation instanceof CSSAnimation && markedLoop(target, animation.effect?.pseudoElement, animation.animationName, timing?.iterations, timing?.duration),
        component: componentBudget(target, animation.effect?.pseudoElement, properties, animation.animationName),
        duration: Number(timing?.duration ?? 0), delay: timing?.delay ?? 0, end: Number(end ?? 0), properties };
    });
    const pageTimelines = timelines.filter(timeline => !timeline.component && !timeline.ambientLoop);
    const componentTimelines = timelines.filter(timeline => timeline.component);
    for (const timeline of componentTimelines) {
      if (timeline.duration > timeline.component.duration || timeline.end > timeline.component.end) cssOverBudget.push(timeline);
    }
    samples.push(...pageTimelines.map(timeline => timeline.duration));
    if (level === 'reduced') for (const timeline of pageTimelines) {
      if (timeline.properties.some(property => !['opacity', 'color', 'backgroundColor', 'borderColor', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor'].includes(property))) illegalReduced.push(timeline);
    }
    const viewTransitions = timelines.filter(timeline => timeline.component)
      .map(({ target, duration, properties }) => ({ target, duration, properties }));
    for (const element of document.querySelectorAll('*')) {
      for (const pseudo of [null, '::before', '::after', ...(element.tagName === 'DETAILS' ? ['::details-content'] : [])]) {
        const style = getComputedStyle(element, pseudo);
        // The exact loop declaration has its own strict duration/state oracle.
        // Its transitions and every other animation retain the original budget.
        const durationMs = part => Number.parseFloat(part) * (part.trim().endsWith('ms') ? 1 : 1000);
        const ambientLoop = style.animationDuration.split(',').length === 1 && markedLoop(element, pseudo, style.animationName,
          style.animationIterationCount === 'infinite' ? Infinity : NaN, durationMs(style.animationDuration));
        const durations = [style.transitionDuration, ...(ambientLoop ? [] : [style.animationDuration])].flatMap(value => value.split(',').map(durationMs));
        const properties = style.transitionProperty.split(',').map(value => value.trim());
        const animationProperties = { 'workbench-slide-in': ['opacity', 'translate'],
          'workbench-slide-out': ['opacity', 'translate'], 'theme-circle-reveal': ['clipPath'],
          'constitution-dot-hover': ['transform'],
          'birth-sheet-dismiss': ['transform'], 'birth-sheet-scrim-dismiss': ['opacity'] }[style.animationName];
        const component = animationProperties
          ? componentBudget(element, pseudo, animationProperties, style.animationName)
          : style.animationName === 'none' && componentBudget(element, pseudo, properties);
        if (!component) samples.push(...durations);
        if (durations.some(value => value > (component ? component.duration : budget))) cssOverBudget.push({ tag: element.tagName, element: element.getAttribute('class'), id: element.id, pseudo,
          transitionProperty: style.transitionProperty, transitionDuration: style.transitionDuration, animation: style.animationName, animationDuration: style.animationDuration });
        if (level === 'reduced' && !component && durations.some(value => value > 0)) {
          if (properties.some(property => !allowed.includes(property))) illegalReduced.push({ element: element.className, pseudo, properties });
          if (style.animationName !== 'none' && !ambientLoop) illegalReduced.push({ element: element.className, pseudo, animation: style.animationName });
        }
      }
    }
    return { level, count: samples.length, maximum: Math.max(...samples), maximumEnd: Math.max(0, ...pageTimelines.map(timeline => timeline.end)), illegalReduced, cssOverBudget, viewTransitions, timelines };
  }, { loopRules: ambientLoopRules });
  snapshot.fusionLoops = fusionLoops;
  if (testInfo) await testInfo.attach(name, { body: JSON.stringify(snapshot), contentType: 'application/json' });
  expect(snapshot.count).toBeGreaterThan(0);
  expect(snapshot.maximum).toBeLessThanOrEqual({ full: 320, reduced: 120, off: 0 }[snapshot.level]);
  expect(snapshot.maximumEnd, 'Duration plus stagger/delay stays within the whole-page budget').toBeLessThanOrEqual({ full: 400, reduced: 120, off: 0 }[snapshot.level]);
  expect(snapshot.illegalReduced).toEqual([]);
  expect(snapshot.cssOverBudget).toEqual([]);
  return snapshot;
}

export async function expectIndicatorAligned(page, track) {
  await expect(track).toHaveAttribute('data-indicator-ready', 'true');
  await waitForAnimations(page);
  const indicator = track.locator(':scope > .motion-segment-indicator');
  const selected = track.locator(':scope > :is([aria-current="page"], [aria-checked="true"], [aria-pressed="true"])');
  await expect(indicator).toBeVisible();
  await expect.poll(async () => {
    const [block, button] = await Promise.all([indicator.boundingBox(), selected.boundingBox()]);
    if (!block || !button) return Number.POSITIVE_INFINITY;
    return Math.max(...['x', 'y', 'width', 'height'].map(axis => Math.abs(block[axis] - button[axis])));
  }, { message: 'The settled indicator and selected button must align within 1px' }).toBeLessThanOrEqual(1);
}

/** Observe the live DOM and actual decorative layer without replacing or
 * pausing its animation. Input snapshots are captured before React commits. */
export async function observeViewTransitions(page) {
  await page.evaluate(() => {
    window.motionTransitions = [];
    const html = document.documentElement;
    const retainedVisibility = () => [...document.querySelectorAll('main .retained-session')]
      .map(session => ({ hidden: session.hidden, inert: session.inert }));
    const readLive = () => ({ text: document.querySelector('main')?.innerText, sessions: retainedVisibility() });
    let before = readLive();
    for (const event of ['click', 'keydown', 'popstate']) {
      window.addEventListener(event, () => { before = readLive(); }, true);
    }
    const seenDirections = new WeakMap();
    const observe = () => {
      if (html.dataset.motionPhase !== 'playing') return;
      const outgoing = document.querySelector('[data-motion-outgoing]');
      const direction = html.dataset.navigationDirection;
      const directionKey = direction ?? '';
      // A shared-axis reversal changes direction on the same decorative layers.
      if (!outgoing || seenDirections.get(outgoing) === directionKey) return;
      seenDirections.set(outgoing, directionKey);
      const root = document.querySelector('.theme-root');
      const after = readLive();
      window.motionTransitions.push({ scope: html.dataset.viewTransition,
        direction,
        before: before.text, after: after.text, beforeSessions: before.sessions, afterSessions: after.sessions,
        outgoing: { scope: outgoing.dataset.motionOutgoing, inert: outgoing.inert,
          ariaHidden: outgoing.getAttribute('aria-hidden'), pointerEvents: getComputedStyle(outgoing).pointerEvents,
          pictures: outgoing.querySelectorAll('[data-motion-picture]').length },
        theme: root.dataset.theme, switching: root.hasAttribute('data-theme-switching'),
        transitionsSuppressed: [...root.querySelectorAll('*')].every(element =>
          getComputedStyle(element).transitionDuration.split(',').every(duration => Number.parseFloat(duration) === 0)),
      });
    };
    new MutationObserver(observe).observe(html, {
      attributes: true, attributeFilter: ['data-motion-phase', 'data-view-transition', 'data-navigation-direction'],
      childList: true, subtree: true,
    });
  });
}

export function expectNoOutlineTransition(transitionProperty, transitionDuration) {
  const properties = transitionProperty.split(',').map(value => value.trim());
  const durations = transitionDuration.split(',').map(value => value.trim());
  // CSS repeats shorter duration lists to match transition-property; any extra
  // durations are ignored. The default all / 0s does not animate the outline.
  for (const [index, property] of properties.entries()) {
    if (property === 'all' || property.startsWith('outline')) {
      const duration = durations[index % durations.length];
      expect(Number.parseFloat(duration), `Focus outline transitions must have zero duration (${property}: ${duration})`).toBe(0);
    }
  }
}

export async function expectImmediateFocusRing(page, target) {
  await page.keyboard.press('Tab');
  // Inspect in the same task that moves keyboard focus, before another frame.
  const ring = await target.evaluate(element => {
    element.focus();
    const style = getComputedStyle(element);
    return { outline: style.outlineStyle, width: style.outlineWidth, offset: style.outlineOffset, transition: style.transitionProperty, duration: style.transitionDuration };
  });
  expect(ring.outline).toBe('solid');
  expect(ring.width).toBe('2px');
  expect(ring.offset).toBe('2px');
  expectNoOutlineTransition(ring.transition, ring.duration);
  await expect(target).toBeFocused();
}
