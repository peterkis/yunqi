// Release acceptance for the real, unthrottled WebView2 workload. Use the
// recorded windows, never the runner's cached PASS/FAIL or its exit status.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { summarize } = require('./workbench-performance.cjs');

const minimum = {
  openStages: 1, closeStages: 1, annual: 1, annualBack: 1,
  time: 1, calculate: 1, timeBack: 1, birth: 1, form: 1,
  firstQuestion: 1, answer: 7, submit: 1, review: 1, reviewBack: 1,
  tab: 12, collapse: 1, preview: 1, restore: 1,
};

function deviceMotion(report, candidateHash) {
  assert.equal(report.mode, 'release-playwright-cdp');
  assert.equal(report.workload, 'workbench');
  assert.ok(!report.failure, 'The release run did not complete');
  assert.equal(report.executables.rust.sha256, candidateHash, 'Candidate executable mismatch');
  const runs = report.runs.filter(r => r.label === 'rust');
  assert.ok(runs.length >= 5, 'Collect at least five independent candidate launches');
  let viewport;
  const samples = runs.flatMap((r, index) => {
    assert.equal(r.round, index + 1);
    assert.deepEqual(r.exit, { code: 0, signal: null });
    assert.match(r.userAgent, /Windows.*Edg\//);
    viewport ??= r.idle.viewport;
    assert.deepEqual(r.idle.viewport, viewport);
    assert.deepEqual(r.after.viewport, viewport);
    assert.ok(viewport.width > 0 && viewport.height > 8);
    const { memory, samples } = r.workbench;
    assert.ok(memory.some(m => m.stage === 'restored') && memory.every(m => m.view.focused),
      'The window did not remain in the foreground through restore');
    for (const [action, count] of Object.entries(minimum)) {
      assert.ok(samples.filter(s => s.action === action).length >= count, 'Missing windows for ' + action);
    }
    for (const sample of samples) {
      assert.ok(!sample.lostFocus && sample.span > 0 && sample.previous >= sample.end &&
        Math.abs(sample.end - sample.start - sample.span) < 0.01 &&
        sample.intervals.reduce((total, ms) => total + ms, 0) >= sample.span - 0.01,
      'Incomplete foreground window for ' + sample.action);
    }
    return samples;
  });
  const byAction = summarize(samples);
  const scenes = Object.entries(byAction).map(([action, summary]) => {
    const intervals = samples.filter(s => s.action === action).flatMap(s => s.intervals);
    const fps = 1000 * intervals.length / intervals.reduce((total, ms) => total + ms, 0);
    // A 59.94 Hz panel reports 60 when rounded to whole frames per second.
    return { action, windows: summary.windows, fps, p95: summary.frames.p95, max: summary.frames.max,
      over25: summary.over25, intervals: intervals.length,
      passed: Math.round(fps) >= 60 && summary.intervalBudget === 'PASS' };
  });
  return { viewport, launches: runs.length, scenes, passed: scenes.every(s => s.passed) };
}

if (require.main === module) {
  try {
    const [record, candidate] = process.argv.slice(2);
    assert.ok(record && candidate, 'Usage: pnpm test:motion:device <workbench.json> <candidate.exe>');
    const report = JSON.parse(readFileSync(record, 'utf8'));
    const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');
    assert.equal(report.runner, sha(join(__dirname, 'windows-desktop-benchmark.cjs')), 'Runner mismatch');
    assert.equal(report.sampler, sha(join(__dirname, 'workbench-performance.cjs')), 'Sampler mismatch');
    const result = deviceMotion(report, sha(candidate));
    console.log(JSON.stringify(result, null, 2));
    if (!result.passed) process.exitCode = 1;
  } catch (error) {
    console.error('Invalid or missing 1x device evidence:', error.message);
    process.exitCode = 2;
  }
}

module.exports = { deviceMotion };
