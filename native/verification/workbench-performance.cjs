// Local, opt-in release measurements. Keep cases, thresholds and quantile method identical across builds.
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

function distribution(values) {
  assert(values.length && values.every(v => Number.isFinite(v) && v >= 0), 'Missing or invalid measurements');
  const sorted = values.toSorted((a, b) => a - b);
  const at = p => sorted[Math.ceil(p * sorted.length) - 1];
  return { count: values.length, min: sorted[0], p50: at(.5), p95: at(.95), max: sorted.at(-1) };
}

function summarize(samples) {
  assert(samples.length, 'No actions observed');
  return Object.fromEntries([...new Set(samples.map(s => s.action))].map(action => {
    const windows = samples.filter(s => s.action === action);
    const intervals = windows.flatMap(s => {
      assert(s.intervals.length && s.intervals.every(t => t > 0), 'Invalid frame window');
      return s.intervals;
    });
    const frames = distribution(intervals);
    const over25 = intervals.filter(t => t > 25).length;
    const events = windows.flatMap(s => s.events);
    const processing = windows.flatMap(s => s.processing ?? []);
    const longFrames = windows.flatMap(s => s.longFrames);
    return [action, {
      windows: windows.length, frames, over25, over50: intervals.filter(t => t > 50).length,
      interruptedWindows: windows.filter(s => s.intervals.some(t => t > 25)).length,
      observedClicks: events.length ? distribution(events) : null,
      clickProcessing: processing.length ? distribution(processing) : null,
      longFrames: longFrames.length ? distribution(longFrames) : null,
      intervalBudget: frames.p95 <= 18 && over25 * 100 <= frames.count && frames.max <= 50 ? 'PASS' : 'FAIL',
    }];
  }));
}

// The only recorded content is timing data. Start with a frame before the trusted input so the
// interval containing synchronous layout is included. Stop the previous sampler before starting another.
function installSampler() {
  let active;
  let frame;
  const observers = [];
  for (const type of ['event', 'long-animation-frame']) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
    const observer = new PerformanceObserver(list => {
      for (const event of list.getEntries()) {
        if (!active?.start || event.startTime > active.end) continue;
        if (type === 'long-animation-frame') {
          // The first slow frame can begin before dispatching the input.
          if (event.startTime + event.duration > active.input) active.longFrames.push(event.duration);
        } else if (event.startTime >= active.input && event.name === 'click' && event.interactionId) {
          active.events.push(event.duration);
          active.processing.push(event.processingEnd - event.processingStart);
        }
      }
    });
    observer.observe(type === 'event' ? { type, durationThreshold: 16 } : { type });
    observers.push(observer);
  }
  const mark = event => {
    if (!active || active.start || !event.isTrusted) return;
    active.input = event.timeStamp;
    active.start = performance.now();
    active.end = active.start + active.span;
  };
  const lost = () => { if (active) active.lostFocus = true; };
  window.addEventListener('click', mark, true);
  window.addEventListener('keydown', mark, true);
  window.addEventListener('blur', lost);
  document.addEventListener('visibilitychange', lost);
  const visible = () => document.hasFocus() && !document.hidden &&
    document.querySelector('.theme-root')?.dataset.motion === 'full';
  const tick = time => {
    const sample = active;
    if (!sample) return;
    if (sample.start && time > sample.start && sample.previous < sample.end) {
      sample.intervals.push(time - sample.previous);
    }
    sample.previous = time;
    if (!sample.start || time < sample.end) frame = requestAnimationFrame(tick);
  };
  return {
    begin(action, span) {
      if (active || !visible()) throw new Error('Expected a focused standard-motion app');
      return new Promise(resolve => {
        active = { action, span, intervals: [], events: [], processing: [], longFrames: [] };
        frame = requestAnimationFrame(t => { tick(t); resolve(); });
      });
    },
    finish() {
      cancelAnimationFrame(frame);
      const result = active;
      active = undefined;
      if (!visible() || result.lostFocus || !result.start || result.previous < result.end) {
        throw new Error('Incomplete foreground sample: ' + result.action);
      }
      return result;
    },
    dispose() {
      cancelAnimationFrame(frame);
      for (const observer of observers) observer.disconnect();
      window.removeEventListener('click', mark, true);
      window.removeEventListener('keydown', mark, true);
      window.removeEventListener('blur', lost);
      document.removeEventListener('visibilitychange', lost);
    },
  };
}

// Read the process tree externally during the wait. Polling the document or
// forcing collection would change the memory behaviour we are measuring.
async function compactTimeline(snapshot, now = () => performance.now(), wait = delay) {
  const started = now();
  const observations = [];
  for (const at of [3500, 8500, 10500, 12500, 15000, 18000, 20500, 23000, 30000]) {
    await wait(Math.max(0, started + at - now()));
    const elapsedMs = now() - started;
    const tree = await snapshot();
    observations.push({ at, elapsedMs, tree });
  }
  return observations;
}

async function measureWorkbench(page, snapshot, { cycles = 4, soakMs = 0, compactSnapshot } = {}) {
  const sampler = await page.evaluateHandle(installSampler);
  const samples = [];
  const memory = [];
  const errors = [];
  const onError = error => errors.push(error.name);
  page.on('pageerror', onError);
  const button = name => page.getByRole('button', { name, exact: true });
  const link = name => page.getByRole('link', { name, exact: true });
  async function sample(action, target, span = 500, key) {
    await sampler.evaluate((probe, args) => probe.begin(...args), [action, span]);
    if (key) await target.press(key);
    else await target.click();
    await delay(span + 120);
    samples.push(await sampler.evaluate(probe => probe.finish()));
  }
  async function checkpoint(stage) {
    const view = await page.evaluate(() => ({
      width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
      elements: document.querySelectorAll('*').length,
      hiddenBodies: document.querySelectorAll('details:not([open]) > :not(summary), details:not([open]) > :not(summary) *').length,
      animations: document.getAnimations().filter(a => a.playState === 'running').length,
      focused: document.hasFocus(), elapsedMs: performance.now(),
    }));
    memory.push({ stage, view, tree: await snapshot() });
  }
  try {
    await checkpoint('home');
    const stages = page.locator('.current-all-stages > summary');
    await sample('openStages', stages, 610);
    await page.getByRole('region', { name: '六气交接时间线' }).waitFor();
    await sample('closeStages', stages);
    await sample('annual', link('年度详情'));
    await page.getByRole('combobox', { name: '分析年份' }).waitFor();
    await sample('annualBack', button('返回'));
    await sample('time', link('指定时点'));
    await sample('calculate', button('开始分析'));
    await page.getByRole('region', { name: '指定时点分析结果', exact: true }).waitFor();
    await sample('timeBack', button('返回'));
    await sample('birth', link('先天对照'));
    await sample('form', link('体质量表'), 700);
    await sample('firstQuestion', page.getByRole('radio', { name: '男性量表', exact: true }));
    const form = page.getByRole('form', { name: '中医体质量表', exact: true });
    for (let i = 1; i <= 26; i++) {
      await form.locator('.constitution-position[aria-label*="当前第 ' + i + ' 题"]').waitFor();
      const option = form.getByRole('radiogroup').getByRole('radio').first();
      if (i === 26) await sample('submit', option, 750);
      else if (i === 1 || i % 4 === 0) await sample('answer', option, 340);
      else await option.click();
    }
    await page.getByRole('region', { name: '体质测评结果', exact: true }).waitFor();
    await sample('review', button('核对作答'), 650);
    assert.equal(await page.getByRole('list', { name: '已作答题目' }).getByRole('button').count(), 26);
    await sample('reviewBack', button('返回'), 650);
    const start = performance.now();
    for (let i = 1; i <= cycles || performance.now() - start < soakMs; i++) {
      for (const name of ['当下运气', '先天对照', '体质量表']) {
        await sample('tab', link(name), 450);
        assert.equal(await link(name).getAttribute('aria-current'), 'page');
      }
      await button('核对作答').waitFor();
      if (i === 1 || i === cycles || i % 25 === 0) await checkpoint('tabs-' + i);
    }
    await checkpoint('operated');
    await sample('collapse', button('收起为贴顶刘海'), 750);
    await page.locator('.yqt-notch[data-state=compact][data-motion-phase=settled]').waitFor();
    let settling;
    if (compactSnapshot) {
      settling = await compactTimeline(compactSnapshot);
      await page.locator('.yqt-notch[data-state=compact][data-motion-phase=settled]').waitFor();
      await checkpoint('compact-30s');
    } else {
      await delay(12_500);
      await checkpoint('compact');
    }
    const notch = page.locator('.yqt-notch');
    await sample('preview', notch, 900, 'Enter');
    await page.locator('.yqt-notch[data-state=preview][data-motion-phase=settled]').waitFor();
    await sample('restore', notch, 750, 'Enter');
    await button('核对作答').waitFor();
    await checkpoint('restored');
    await button('结束并销毁').click();
    await button('确认销毁').click();
    await page.getByRole('radio', { name: '男性量表', exact: true }).waitFor();
    assert.deepEqual(errors, []);
    return { samples, memory, settling, summary: summarize(samples) };
  } finally {
    page.off('pageerror', onError);
    await sampler.evaluate(probe => probe.dispose()).catch(() => {});
    await sampler.dispose();
  }
}

module.exports = { distribution, summarize, measureWorkbench, compactTimeline };
