import { expect } from '@playwright/test';

// Independent acceptance values from the approved current-page design.
export const fusionLoopRules = {
  'fusion-orbit': { duration: 120000, token: '--fusion-orbit-duration', selector: '[data-current-fusion] .fusion-orbit.fusion-loop' },
  'fusion-pulse': { duration: 2800, token: '--fusion-pulse-duration', selector: '[data-current-fusion] .fusion-loop:is(.fusion-progress-pulse, .fusion-live-halo)' },
  qiBreathPrimary: { duration: 10000, token: '--fusion-aura-duration', selector: '[data-current-fusion] .fusion-annual-aura > .fusion-aura-primary.fusion-loop' },
  qiBreathSecondary: { duration: 12600, token: '--fusion-aura-secondary-duration', selector: '[data-current-fusion] .fusion-annual-aura > .fusion-aura-secondary.fusion-loop' },
  qiBreathCore: { duration: 9400, token: '--fusion-aura-core-duration', selector: '[data-current-fusion] .fusion-annual-aura > .fusion-aura-core.fusion-loop' },
  qiBreathReflection: { duration: 10000, token: '--fusion-aura-duration', selector: '[data-current-fusion] .fusion-annual-aura > .fusion-aura-reflection.fusion-loop' },
};
export const ambientLoopRules = {
  ...fusionLoopRules,
  'back-to-top-wave': { duration: 3400, selector: '.theme-root[data-motion="full"] .panel-back-to-top[data-visible] .panel-back-to-top__wave' },
};

/** Self-contained so Playwright can evaluate the same oracle in the page.
 * Settling skips only real, explicitly named CSS loops on their marked target.
 * The full snapshot separately checks duration, tokens and lifecycle state. */
export function readFusionLoopSnapshot({ rules, settledOnly = false }) {
  const animations = document.getAnimations();
  const hasCssElementTarget = animation => typeof CSSAnimation === 'function' && animation instanceof CSSAnimation &&
    animation.effect?.target instanceof Element && !animation.effect.pseudoElement;
  const matchesRule = animation => hasCssElementTarget(animation) && Object.hasOwn(rules, animation.animationName) &&
    animation.effect.target.matches(rules[animation.animationName].selector);
  const isCandidate = animation => hasCssElementTarget(animation) && animation.effect.target.matches('.fusion-loop');
  if (settledOnly) {
    return animations.every(animation => {
      if (animation.playState === 'finished') return true;
      if (!matchesRule(animation)) return false;
      const timing = animation.effect.getTiming();
      return timing.iterations === Infinity && timing.duration === rules[animation.animationName].duration;
    });
  }

  const failures = [];
  const loops = [];
  const declarations = [];
  const forcedColors = typeof matchMedia === 'function' && matchMedia('(forced-colors: active)').matches;
  const systemReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const highContrast = matchMedia('(prefers-contrast: more)').matches;
  const isAura = target => Boolean(target.closest('.fusion-annual-aura'));
  const milliseconds = value => {
    const text = value.trim();
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/.test(text)) return NaN;
    return Number.parseFloat(text) * (text.endsWith('ms') ? 1 : 1000);
  };
  const fail = (record, reason) => failures.push({ ...record, reason });
  const sameTime = (actual, expected) => Number.isFinite(actual) && Math.abs(actual - expected) < 0.01;

  // Check actual clipping independently of the marker that drives the CSS.
  const clipped = new Map();
  function outsideReader(target) {
    const card = target.closest('.current-overview__annual');
    if (!card || typeof IntersectionObserver !== 'function') return false;
    if (!clipped.has(card)) {
      const area = card.closest('main')?.getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      clipped.set(card, bounds.bottom < (area?.top ?? 0) || bounds.top > (area?.bottom ?? innerHeight));
    }
    return clipped.get(card);
  }

  function state(target, record) {
    const root = target.closest('[data-current-fusion]');
    if (!root) { fail(record, 'Loop target has no current atmosphere owner'); return undefined; }
    const level = root.closest('.theme-root')?.dataset.motion;
    const awake = root.dataset.fusionAwake;
    const running = root.dataset.fusionRunning;
    if (!['full', 'reduced', 'off'].includes(level) ||
        !['true', 'false'].includes(awake) || !['true', 'false'].includes(running)) {
      fail(record, 'Loop owner must declare its motion level and lifecycle state');
    }
    const shouldRun = level === 'full' && awake === 'true';
    if (running !== String(shouldRun)) fail(record, 'Loop running state contradicts full/awake');
    if (root.closest('[hidden]') && awake === 'true') fail(record, 'A hidden retained view cannot be awake');
    const plays = shouldRun && !outsideReader(target) && !(systemReduced && isAura(target));
    return { level, awake, running, playState: plays ? 'running' : 'paused' };
  }

  function specification(target, name, style, record) {
    const rule = Object.hasOwn(rules, name) ? rules[name] : undefined;
    if (!rule || !target.matches(rule.selector)) {
      fail(record, 'Loop uses an unapproved animation target');
      return undefined;
    }
    const owner = state(target, record);
    if (!owner) return undefined;
    const base = milliseconds(style.getPropertyValue(rule.token));
    if (!sameTime(base, rule.duration)) fail(record, 'Loop duration token differs from the approved design');
    return { ...owner, duration: rule.duration };
  }

  for (const animation of animations.filter(isCandidate)) {
    const target = animation.effect.target;
    const style = getComputedStyle(target);
    const timing = animation.effect.getTiming();
    const record = { name: animation.animationName, target: target.getAttribute('class'),
      duration: Number(timing.duration), iterations: timing.iterations === Infinity ? 'infinite' : timing.iterations,
      playState: animation.playState, delay: timing.delay };
    const spec = specification(target, animation.animationName, style, record);
    loops.push({ ...record, awake: spec?.awake, level: spec?.level });
    if (forcedColors) fail(record, 'Forced colors must remove decorative CSS animations');
    if (highContrast && isAura(target)) fail(record, 'High contrast must remove breathing animations');
    if (timing.iterations !== Infinity) fail(record, 'An approved ambient loop must have infinite iterations');
    if (spec && !sameTime(record.duration, spec.duration)) fail(record, 'Actual loop duration differs from its design budget');
    if (spec && animation.playState !== spec.playState) fail(record, 'Actual loop play state differs from its owner');
  }

  // Inspect paused/hidden declarations too: display:none can remove the
  // animation object without removing a retained view's CSS declaration.
  for (const target of document.querySelectorAll('.fusion-loop')) {
    const style = getComputedStyle(target);
    const record = { name: style.animationName, target: target.getAttribute('class'),
      duration: style.animationDuration, iterations: style.animationIterationCount,
      playState: style.animationPlayState, delay: style.animationDelay };
    declarations.push(record);
    if (record.name === 'none') {
      const owner = state(target, record);
      if (!forcedColors && !(highContrast && isAura(target)) && owner?.running === 'true') fail(record, 'An awake loop has no declared animation');
      continue;
    }
    if (!Object.hasOwn(rules, record.name)) { fail(record, 'Marked loop uses an unapproved animation name or list'); continue; }
    const spec = specification(target, record.name, style, record);
    if (spec?.playState === 'running' && !forcedColors && !animations.some(animation => isCandidate(animation) &&
        animation.effect.target === target && animation.animationName === record.name)) {
      fail(record, 'A running declaration must own a real CSSAnimation');
    }
    if (forcedColors) fail(record, 'Forced colors must remove decorative animation declarations');
    if (highContrast && isAura(target)) fail(record, 'High contrast must remove breathing animation declarations');
    if (record.iterations !== 'infinite') fail(record, 'Loop CSS must declare infinite iterations');
    if (spec && !sameTime(milliseconds(record.duration), spec.duration)) fail(record, 'Declared loop duration differs from its design budget');
    if (spec && record.playState !== spec.playState) fail(record, 'Declared loop play state differs from its owner');
  }
  return { loops, declarations, failures };
}

export async function expectFusionLoops(page, testInfo, name = 'fusion-loops') {
  const snapshot = await page.evaluate(readFusionLoopSnapshot, { rules: fusionLoopRules });
  if (testInfo) await testInfo.attach(name, { body: JSON.stringify(snapshot, null, 2), contentType: 'application/json' });
  expect(snapshot.failures, 'Approved current-page loops keep their exact duration and pause boundary').toEqual([]);
  return snapshot;
}
