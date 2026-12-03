import { expect } from '@playwright/test';

// Independent acceptance values from the approved current-page design.
export const fusionLoopRules = {
  'fusion-breathe-primary': { duration: 9000, token: '--fusion-breathe-duration', modes: ['1', '6'] },
  'fusion-breathe-secondary': { duration: 9000, token: '--fusion-breathe-duration', delay: -4500, delayToken: '--fusion-breathe-offset', modes: ['1', '6'] },
  'fusion-orbit': { duration: 120000, token: '--fusion-orbit-duration', modes: ['2', '6'] },
  'fusion-pulse': { duration: 2800, token: '--fusion-pulse-duration', modes: ['2', '3', '6'] },
  'fusion-drift': { duration: 18000, token: '--fusion-drift-base', step: 900, stepToken: '--fusion-drift-step', modes: ['4'] },
};

/** Self-contained so Playwright can evaluate the same oracle in the page.
 * Settling skips only real, explicitly named CSS loops on their marked target.
 * The full snapshot separately checks duration, tokens and lifecycle state. */
export function readFusionLoopSnapshot({ rules, settledOnly = false }) {
  const animations = document.getAnimations();
  const isCandidate = animation => typeof CSSAnimation === 'function' && animation instanceof CSSAnimation &&
    animation.effect?.target instanceof Element && !animation.effect.pseudoElement &&
    animation.effect.target.matches('.fusion-loop') &&
    Boolean(animation.effect.target.closest('[data-fusion-mode]')) &&
    Object.hasOwn(rules, animation.animationName);
  if (settledOnly) {
    return animations.every(animation => animation.playState === 'finished' ||
      (isCandidate(animation) && animation.effect.getTiming().iterations === Infinity));
  }

  const failures = [];
  const loops = [];
  const declarations = [];
  const forcedColors = typeof matchMedia === 'function' && matchMedia('(forced-colors: active)').matches;
  const milliseconds = value => {
    const text = value.trim();
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/.test(text)) return NaN;
    return Number.parseFloat(text) * (text.endsWith('ms') ? 1 : 1000);
  };
  const fail = (record, reason) => failures.push({ ...record, reason });
  const sameTime = (actual, expected) => Number.isFinite(actual) && Math.abs(actual - expected) < 0.01;

  function state(target, record) {
    const root = target.closest('[data-fusion-mode]');
    if (!root) { fail(record, 'Loop target has no current atmosphere owner'); return undefined; }
    const level = root.closest('.theme-root')?.dataset.motion;
    const mode = root.dataset.fusionMode;
    const awake = root.dataset.fusionAwake;
    const running = root.dataset.fusionRunning;
    if (!['full', 'reduced', 'off'].includes(level) ||
        !['true', 'false'].includes(awake) || !['true', 'false'].includes(running)) {
      fail(record, 'Loop owner must declare its motion level and lifecycle state');
    }
    const shouldRun = level === 'full' && awake === 'true' && mode !== '0';
    if (running !== String(shouldRun)) fail(record, 'Loop running state contradicts full/awake/mode');
    if (root.closest('[hidden]') && awake === 'true') fail(record, 'A hidden retained view cannot be awake');
    return { level, mode, awake, running, playState: shouldRun ? 'running' : 'paused' };
  }

  function specification(target, name, style, record) {
    const rule = rules[name];
    const owner = state(target, record);
    if (!rule || !owner) return undefined;
    if (!rule.modes.includes(owner.mode)) fail(record, 'Loop is mounted in a mode that does not own it');
    const base = milliseconds(style.getPropertyValue(rule.token));
    if (!sameTime(base, rule.duration)) fail(record, 'Loop duration token differs from the approved design');
    let duration = rule.duration;
    if (rule.step !== undefined) {
      const rawIndex = style.getPropertyValue('--particle-index').trim();
      const index = Number(rawIndex);
      if (rawIndex === '' || !Number.isInteger(index) || index < 0 || index > 19) fail(record, 'Particle index must be 0–19');
      const step = milliseconds(style.getPropertyValue(rule.stepToken));
      if (!sameTime(step, rule.step)) fail(record, 'Particle duration step differs from the approved design');
      duration += index * rule.step;
    }
    if (rule.delayToken && !sameTime(milliseconds(style.getPropertyValue(rule.delayToken)), rule.delay)) {
      fail(record, 'Secondary breathing offset differs from the approved design');
    }
    return { ...owner, duration, delay: rule.delay };
  }

  for (const animation of animations.filter(isCandidate)) {
    const target = animation.effect.target;
    const style = getComputedStyle(target);
    const timing = animation.effect.getTiming();
    const record = { name: animation.animationName, target: target.getAttribute('class'),
      duration: Number(timing.duration), iterations: timing.iterations === Infinity ? 'infinite' : timing.iterations,
      playState: animation.playState, delay: timing.delay };
    const spec = specification(target, animation.animationName, style, record);
    loops.push({ ...record, mode: spec?.mode, awake: spec?.awake, level: spec?.level });
    if (forcedColors) fail(record, 'Forced colors must remove decorative CSS animations');
    if (timing.iterations !== Infinity) fail(record, 'An approved ambient loop must have infinite iterations');
    if (spec && !sameTime(record.duration, spec.duration)) fail(record, 'Actual loop duration differs from its design budget');
    if (spec && animation.playState !== spec.playState) fail(record, 'Actual loop play state differs from its owner');
    if (spec?.delay !== undefined && !sameTime(timing.delay, spec.delay)) fail(record, 'Actual breathing offset differs from its design budget');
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
      if (!forcedColors && owner?.running === 'true') fail(record, 'An awake loop has no declared animation');
      continue;
    }
    if (!Object.hasOwn(rules, record.name)) { fail(record, 'Marked loop uses an unapproved animation name or list'); continue; }
    const spec = specification(target, record.name, style, record);
    if (spec?.running === 'true' && !forcedColors && !animations.some(animation => isCandidate(animation) &&
        animation.effect.target === target && animation.animationName === record.name)) {
      fail(record, 'A running declaration must own a real CSSAnimation');
    }
    if (forcedColors) fail(record, 'Forced colors must remove decorative animation declarations');
    if (record.iterations !== 'infinite') fail(record, 'Loop CSS must declare infinite iterations');
    if (spec && !sameTime(milliseconds(record.duration), spec.duration)) fail(record, 'Declared loop duration differs from its design budget');
    if (spec && record.playState !== spec.playState) fail(record, 'Declared loop play state differs from its owner');
    if (spec?.delay !== undefined && !sameTime(milliseconds(record.delay), spec.delay)) fail(record, 'Declared breathing offset differs from its design budget');
  }
  return { loops, declarations, failures };
}

export async function expectFusionLoops(page, testInfo, name = 'fusion-loops') {
  const snapshot = await page.evaluate(readFusionLoopSnapshot, { rules: fusionLoopRules });
  if (testInfo) await testInfo.attach(name, { body: JSON.stringify(snapshot, null, 2), contentType: 'application/json' });
  expect(snapshot.failures, 'Approved current-page loops keep their exact duration and pause boundary').toEqual([]);
  return snapshot;
}
