// Drive ordinary UI actions against the installed WebView, for the native Windows test.
const { readFileSync, writeFileSync, renameSync } = require('node:fs');
const {setTimeout:delay} = require('node:timers/promises');
const SNAPSHOT_TIMEOUT_MS = 2500;
async function waitForNotch(page, state) {
  await page.waitForFunction(expected => {
    const notch = document.querySelector('.yqt-notch');
    if (notch?.dataset.state !== expected || notch.dataset.motionPhase !== 'settled') return false;
    const rect = notch.getBoundingClientRect();
    const width = expected === 'compact' ? 187.6 : 372;
    const height = expected === 'preview' ? 168 : 36;
    return Math.abs(innerWidth - 416) <= 1 && Math.abs(innerHeight - 184) <= 1
      && Math.abs(rect.width - width) <= 1 && Math.abs(rect.height - height) <= 1
      && Math.abs(rect.left + rect.right - innerWidth) <= 1 && Math.abs(rect.top) <= 1;
  }, state, { timeout: state === 'care' ? 22000 : 8000 });
}

// The CLI reconnects for each command. Keep the callbacks with their run on the retained page.
async function updateWindowWatch(page, action, ownerPid = null, runId = null) {
  // Both the bounded PID read and the mutation use the same execution context, even across navigation.
  const view = await page.evaluateHandle(() => window);
  try {
    if (ownerPid !== null) await assertCarePageOwner(view, ownerPid);
    return await view.evaluate(changeWindowWatch, { action, ownerPid, runId });
  } finally { await view.dispose(); }
}

function changeWindowWatch(view, { action, ownerPid, runId }) {
  const key = ownerPid === null ? '__yunqiViewportWatch' : '__yunqiCareWatch';
  let watch = view[key];
  if (watch && watch.ownerPid !== ownerPid) throw Error('The retained observers belong to a different native process');
  if (typeof view.finishNotchViewportCheck === 'function' ||
      (ownerPid !== null && !watch && Array.isArray(view.nativeCareInput)))
    throw Error('Legacy verification listeners have no per-run disposal handles. Use a fresh isolated test page.');
  function dispose() {
    if (!watch) return;
    watch.stopInput?.();
    watch.viewport?.stop();
    delete view[key];
    watch = null;
  }

  const replacePrevious = watch && (watch.runId === null || (runId !== null && watch.runId !== runId));
  if (action === 'begin') {
    if (replacePrevious) dispose();
    return;
  }
  if (action === 'stop' || action === 'stop-input') {
    // A delayed finally from an older run must leave the current observation intact.
    if (!watch || watch.runId !== runId) return;
    if (action === 'stop-input' && watch.viewport) watch.stopInput?.();
    else dispose();
    return;
  }
  if (action === 'check') {
    if (!watch?.viewport || watch.runId !== runId) throw Error('No viewport observation for this run');
    try { return watch.viewport.result(); } finally { dispose(); }
  }
  if (action === 'viewport' && replacePrevious) dispose();
  if (watch && watch.runId !== runId) throw Error('Begin the new verification run before installing observers');
  if (!watch) watch = view[key] = { ownerPid, runId };

  try {
    if (action === 'viewport') {
      if (watch.viewport) return;
      const width = innerWidth, height = innerHeight;
      let changed = null;
      const onResize = () => {
        if (innerWidth !== width || innerHeight !== height) changed ??= [innerWidth, innerHeight];
      };
      watch.viewport = {
        result() { onResize(); return changed; },
        stop() { view.removeEventListener('resize', onResize); },
      };
      view.addEventListener('resize', onResize);
    } else if (action === 'input') {
      if (runId !== null && watch.stopInput) return;
      watch.stopInput?.();
      const log = [];
      const names = ['pointerenter','pointermove','pointerleave','focusin','focusout','blur','resize','visibilitychange'];
      const record = event => {
        if (log.length >= 300) return;
        const notch = document.querySelector('.yqt-notch');
        log.push({ name: event.type, target: event.target?.tagName, x: event.clientX, y: event.clientY,
          time: performance.now(), state: notch?.dataset.state, hover: notch?.matches(':hover'), visible: document.visibilityState });
      };
      watch.stopInput = () => {
        for (const name of names) view.removeEventListener(name, record, true);
        if (view.nativeCareInput === log) delete view.nativeCareInput;
        delete watch.stopInput;
      };
      view.nativeCareInput = log;
      for (const name of names) view.addEventListener(name, record, true);
    }
  } catch (error) { dispose(); throw error; }
}

const watchNotchViewport = (page, runId = null) => updateWindowWatch(page, 'viewport', null, runId);
const stopNotchViewport = (page, runId = null) => updateWindowWatch(page, 'stop', null, runId);

async function checkNotchViewport(page, runId = null, ownerPid = null) {
  const changed = await updateWindowWatch(page, 'check', ownerPid, runId);
  if (changed) throw Error('Notch WebView resized during hover: ' + changed.join('x'));
}

// Executed in the WebView. DOM settlement follows the host commit acknowledgement;
// the read-only owner-thread snapshot independently identifies the accepted frame.
async function readSettledCare({ baselineEpoch, processId, claimWindow, clockSource }) {
  if (!Number.isSafeInteger(baselineEpoch) || baselineEpoch < 0 ||
      !Number.isSafeInteger(processId) || processId <= 0 || !['system', 'file'].includes(clockSource) ||
      typeof claimWindow?.slotId !== 'string' || !Number.isSafeInteger(claimWindow.startsAtMs) ||
      !Number.isSafeInteger(claimWindow.endsBeforeMs) || claimWindow.startsAtMs >= claimWindow.endsBeforeMs) return false;
  const notch = document.querySelector('.yqt-notch');
  function visibleCare() {
    const care = notch?.querySelector('.yqt-notch__care');
    if (!notch?.isConnected || document.querySelector('.yqt-notch') !== notch ||
        notch.dataset.state !== 'care' || notch.dataset.motionPhase !== 'settled' ||
        notch.hasAttribute('data-error') || !care || care.getAttribute('aria-hidden') === 'true' ||
        getComputedStyle(care).opacity !== '1') return false;
    const rect = notch.getBoundingClientRect();
    return Math.abs(innerWidth - 416) <= 1 && Math.abs(innerHeight - 184) <= 1 &&
      Math.abs(rect.width - 372) <= 1 && Math.abs(rect.height - 36) <= 1 &&
      Math.abs(rect.left + rect.right - innerWidth) <= 1 && Math.abs(rect.top) <= 1;
  }
  if (!visibleCare()) return false;
  const snapshot = await window.__TAURI_INTERNALS__.invoke('notch_care_snapshot');
  if (snapshot?.processId !== processId || snapshot.clockSource !== clockSource ||
      snapshot.claimed !== true || !snapshot.enabledHour) return false;
  const { activeClaim, frame } = snapshot;
  if (activeClaim?.slotId !== claimWindow.slotId || typeof activeClaim.localTime !== 'string') return false;
  // The harness compares explicit +08:00 instants. The claim timestamp is the
  // one captured by the owner at acceptance, independent of snapshot time.
  const timestamp = /^(\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3])):[0-5]\d:[0-5]\d(?:\.\d{3})?\+08:00$/.exec(activeClaim.localTime);
  if (timestamp?.[1] !== claimWindow.slotId) return false;
  const claimedAtMs = Date.parse(activeClaim.localTime);
  if (!Number.isSafeInteger(claimedAtMs) || claimedAtMs < claimWindow.startsAtMs ||
      claimedAtMs >= claimWindow.endsBeforeMs) return false;

  if (!Number.isSafeInteger(frame?.epoch) || frame.epoch <= baselineEpoch ||
      !Number.isSafeInteger(frame.sequence) || frame.sequence <= 0 ||
      frame.commit !== true || frame.settledCompact !== false ||
      frame.shape?.width !== 372 || frame.shape.height !== 36 || frame.shape.radius !== 18 ||
      !Array.isArray(frame.shape.points) || frame.shape.points.length < 3 || frame.shape.points.length > 256 ||
      frame.shape.points.some(point => !Array.isArray(point) || point.length !== 2 ||
        !point.every(Number.isFinite) || point[0] < -10.01 || point[0] > 382.01 ||
        point[1] < -0.01 || point[1] > 36.01) || !visibleCare()) return false;
  return snapshot;
}

async function confirmSettledCare(page, request) {
  const deadline = deadlineAfter(request.timeoutMs ?? SNAPSHOT_TIMEOUT_MS);
  const { baselineEpoch, processId, claimWindow, clockSource } = request;
  const snapshot = await readBeforeDeadline(deadline, 'Timed out confirming the native care frame', () =>
    page.evaluate(readSettledCare, { baselineEpoch, processId, claimWindow, clockSource }));
  if (!snapshot || typeof request.claimLocalTime !== 'string' || snapshot.activeClaim?.localTime !== request.claimLocalTime ||
      snapshot.frame.epoch !== request.epoch || snapshot.frame.sequence !== request.sequence)
    throw Error('The native care frame changed or began exiting during raster verification');
  return snapshot;
}

function deadlineAfter(timeoutMs) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0)
    throw Error('A positive care evidence timeout is required');
  return performance.now() + timeoutMs;
}

async function readBeforeDeadline(deadline, message, read) {
  const remaining = deadline - performance.now();
  if (remaining <= 0) throw Error(message);
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error(message)), remaining); });
  try {
    const snapshot = await Promise.race([read(), timeout]);
    if (performance.now() >= deadline) throw Error(message);
    return snapshot;
  } finally { clearTimeout(timer); }
}

function readCareSnapshot(page, timeoutMs = SNAPSHOT_TIMEOUT_MS) {
  return readBeforeDeadline(deadlineAfter(timeoutMs), 'Timed out reading the native care snapshot', () =>
    page.evaluate(() => window.__TAURI_INTERNALS__.invoke('notch_care_snapshot')));
}

// The PowerShell verifier reserves exit 86 for a confirmed different owner.
class CarePageOwnerMismatch extends Error {
  exitCode = 86;
}

// A missing host reply may skip admission. An ordinary verifier or file error must fail it.
class CareSnapshotUnavailable extends Error {
  exitCode = 87;
}

async function readAdmissionSnapshot(page) {
  try {
    const snapshot = await readCareSnapshot(page);
    if (!Number.isSafeInteger(snapshot?.processId) || snapshot.processId <= 0)
      throw Error('The host did not supply a native care snapshot with a process ID.');
    return snapshot;
  } catch (cause) {
    throw new CareSnapshotUnavailable(cause?.message ?? String(cause), { cause });
  }
}

async function saveCareSnapshot(page, path, ownerPid) {
  const snapshot = ownerPid === undefined ? await readAdmissionSnapshot(page)
    : await assertCarePageOwner(page, ownerPid, readAdmissionSnapshot);
  try {
    writeSnapshot(path, snapshot);
  } catch (cause) {
    throw new Error(`Could not persist the native care snapshot for PID ${snapshot.processId} at ${path}: ${cause.message}`, { cause });
  }
}

function requireCareOwnerId(expectedProcessId) {
  if (!Number.isSafeInteger(expectedProcessId) || expectedProcessId <= 0)
    throw Error('A positive native process ID is required for a care window action');
}

async function assertCarePageOwner(page, expectedProcessId, read = readCareSnapshot) {
  requireCareOwnerId(expectedProcessId);
  const snapshot = await read(page);
  const reported = snapshot?.processId;
  if (!Number.isSafeInteger(reported) || reported <= 0)
    throw Error('The debug page did not confirm a positive native process ID.');
  if (reported !== expectedProcessId)
    throw new CarePageOwnerMismatch(`The debug endpoint does not belong to the isolated process (expected PID ${expectedProcessId}, observed PID ${reported}).`);
  return snapshot;
}

async function expandNotch(page, ownerPid) {
  async function activate(button) {
    await button.waitFor();
    if (ownerPid !== undefined) await assertCarePageOwner(page, ownerPid);
    await button.press('Enter');
  }
  const compact = page.getByRole('button', { name: /^速览运气通/ });
  if (await compact.isVisible()) await activate(compact);
  await activate(page.getByRole('button', { name: /^展开运气通/ }));
  await page.getByRole('button', { name: '收起为贴顶刘海', exact: true }).waitFor();
}

async function waitForCarePanelReady(page, ownerPid, runId) {
  requireCareOwnerId(ownerPid);
  await updateWindowWatch(page, 'begin', ownerPid, runId);
  // A previous attempt can lose its endpoint after collapse. Let any ongoing transition finish first.
  const settled = page.locator('.panel-viewport:is([data-panel-phase="expanded"], [data-panel-phase="collapsed"])');
  await settled.waitFor();
  if (await settled.getAttribute('data-panel-phase') === 'collapsed') await expandNotch(page, ownerPid);
  await page.locator('.panel-viewport[data-panel-phase="expanded"]').getByRole('region', { name: '当步运', exact: true }).waitFor();
  await assertCarePageOwner(page, ownerPid);
}

// waitForFunction treats an async predicate's Promise as truthy before it resolves.
// Await each read here; the same monotonic deadline also bounds a hung native invoke.
async function captureSettledCare(page, request) {
  let deadline = deadlineAfter(request.timeoutMs);
  const { baselineEpoch, processId, claimWindow, clockSource } = request;
  const wallClock = clockSource === 'system';
  const expired = 'Timed out waiting for a fresh accepted native care frame';
  if (wallClock && !Number.isSafeInteger(request.captureDeadlineMs))
    throw Error('Wall-clock capture requires an absolute deadline');
  for (;;) {
    // CDP connection and page selection precede this loop. Charge their time
    // to the same absolute cutoff as the native sampler, and never extend a wait.
    if (wallClock) {
      deadline = Math.min(deadline, performance.now() + (request.captureDeadlineMs - Date.now()));
    }
    const snapshot = await readBeforeDeadline(deadline, expired, () =>
      page.evaluate(readSettledCare, { baselineEpoch, processId, claimWindow, clockSource }));
    if (wallClock && Date.now() >= request.captureDeadlineMs) throw Error(expired);
    if (snapshot !== false) {
      if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot))
        throw Error('Invalid native terminal evidence');
      writeSnapshot(request.resultPath, snapshot);
      return snapshot;
    }
    await delay(Math.min(100, Math.max(0, deadline - performance.now())));
  }
}

function writeSnapshot(path, snapshot) {
  writeFileSync(path + '.partial', JSON.stringify(snapshot, null, 2), 'utf8');
  renameSync(path + '.partial', path);
}

module.exports = { waitForNotch, watchNotchViewport, checkNotchViewport, stopNotchViewport, readSettledCare, readCareSnapshot, assertCarePageOwner, runWindowCheck, confirmSettledCare, captureSettledCare };

async function withDebugPage(op, check) {
  const {chromium} = require('playwright-core');
  const Unavailable = op === 'care-snapshot' ? CareSnapshotUnavailable : Error;
  // Readiness is a snapshot, not a wait that can silently cross the hour.
  const singleRead = ['care-snapshot','care-confirm','care-unwatch','care-unwatch-input','stop-viewport'].includes(op);
  const connectAttempts = singleRead ? 1 : 70;
  let browser;
  for (let i=0;i<connectAttempts && !browser;i++) {
    try { browser=await chromium.connectOverCDP(process.env.YUNQI_TEST_DEBUG_ENDPOINT || 'http://127.0.0.1:19382',{timeout:1500}); }
    catch { await delay(250); }
  }
  if (!browser) throw new Unavailable('WebView unavailable');
  try {
    let page;
    const pageAttempts = singleRead ? 1 : 100;
    for(let i=0;i<pageAttempts && !page;i++) {
      page=browser.contexts().flatMap(c=>c.pages()).find(p=>new URL(p.url()).hostname==='tauri.localhost');
      if(!page) await delay(150);
    }
    if (!page) throw new Unavailable('No local sidebar page');
    page.setDefaultTimeout(8000);
    await check(page);
  }finally{await browser.close();}
}

async function runWindowCheck([op, ...args], withPage = withDebugPage) {
  const ownerFlag = '--care-owner-pid=';
  const ownerArgs = args.filter(arg => arg.startsWith(ownerFlag));
  if (ownerArgs.length > 1) throw Error('Only one native process ID can own a care window action');
  const ownerPid = ownerArgs.length ? Number(ownerArgs[0].slice(ownerFlag.length)) : undefined;
  const runFlag = '--watch-run=';
  const runArgs = args.filter(arg => arg.startsWith(runFlag));
  if (runArgs.length > 1 || runArgs[0] === runFlag) throw Error('Expected one nonempty observer run ID');
  const runId = runArgs.length ? runArgs[0].slice(runFlag.length) : null;
  const argument = args.find(arg => !arg.startsWith(ownerFlag) && !arg.startsWith(runFlag));
  await withPage(op, async page => {
    if (op === 'care-ready') {
      await waitForCarePanelReady(page, ownerPid, runId);
      return;
    }
    if (op === 'care-snapshot') {
      await saveCareSnapshot(page, argument, ownerPid);
      return;
    }
    // Each command opens its own connection. Resolve ownership on the exact
    // page that will receive its actions before reaching the first locator.
    const watchActions = { 'care-watch': 'input', 'care-unwatch': 'stop', 'care-unwatch-input': 'stop-input',
      'watch-viewport': 'viewport', 'check-viewport': 'check', 'stop-viewport': 'stop' };
    if (Object.hasOwn(watchActions, op)) {
      requireCareOwnerId(ownerPid);
      if (op === 'check-viewport') await checkNotchViewport(page, runId, ownerPid);
      else await updateWindowWatch(page, watchActions[op], ownerPid, runId);
      return;
    }
    if (ownerPid !== undefined && op !== 'expand') await assertCarePageOwner(page, ownerPid);
    // The Legacy phase runs against an installed pre-notch binary to seed its old position.
    if(op==='care-native-settled' || op==='care-confirm'){
      const request = JSON.parse(readFileSync(argument, 'utf8').replace(/^\uFEFF/, ''));
      if(op==='care-confirm'){
        writeSnapshot(request.resultPath, await confirmSettledCare(page, request));
      }else{
        await captureSettledCare(page, request);
      }
    }else if(op==='legacy-collapse'){
      await page.getByRole('button',{name:'收起为胶囊条',exact:true}).click();
      await page.getByRole('button',{name:/展开运气通/}).waitFor();
    }else if(op==='legacy-expand'){
      await page.getByRole('button',{name:/展开运气通/}).click();
      await page.getByRole('button',{name:'收起为胶囊条',exact:true}).waitFor();
    }else if(op==='standard-motion'){
      const settings=page.locator('details.motion-settings');
      await settings.waitFor();
      if(!await settings.evaluate(el=>el.open)) await settings.locator('summary').click();
      await page.getByRole('radio',{name:'标准',exact:true}).click();
      await page.locator('.theme-root[data-motion="full"]').waitFor();
    }else if(op==='collapse'){
      await page.getByRole('button',{name:'收起为贴顶刘海',exact:true}).click();
      await page.locator('.yqt-notch[data-state="compact"]').waitFor();
    }else if(op==='expand'){
      if (ownerPid !== undefined) await updateWindowWatch(page, 'stop', ownerPid, runId);
      await expandNotch(page, ownerPid);
    }else if(['preview-settled','compact-settled','care-settled'].includes(op)){
      await waitForNotch(page, op.split('-')[0]);
      if(op==='care-settled'){
        const note=page.locator('.yqt-notch__care-message');
        await note.waitFor();
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.yqt-notch__care')).opacity === '1');
        if(!(await note.textContent()).trim()) throw Error('The care row is empty');
      }
    }else if(op==='care-hovered'){
      try {
        await page.locator('.yqt-notch[data-state="care"] .yqt-notch__care .yqt-notch__hint').waitFor({timeout:2500});
      } catch (error) {
        console.error(JSON.stringify(await page.evaluate(() => {
          const notch = document.querySelector('.yqt-notch');
          const hint = notch?.querySelector('.yqt-notch__care .yqt-notch__hint');
          return {
            events: window.nativeCareInput, focus: document.hasFocus(), visible: document.visibilityState,
            state: notch?.dataset, width: notch?.getBoundingClientRect().width,
            hint: hint && {display:getComputedStyle(hint).display,visibility:getComputedStyle(hint).visibility},
            hit: document.elementFromPoint(innerWidth/2,18)?.outerHTML.slice(0,160),
          };
        })));
        throw error;
      }
    }else if(op==='restored'){
      await page.getByRole('button',{name:'收起为贴顶刘海',exact:true}).waitFor();
    }else if(op==='dark'||op==='light'){
      if(await page.locator('.theme-root').getAttribute('data-theme')!==op)
        await page.getByRole('button',{name:/切换至.*主题/}).click();
      await page.locator('.theme-root[data-theme="'+op+'"]').waitFor();
    }else if(op==='ready'){
      await page.getByRole('region',{name:'当步运',exact:true}).waitFor();
    }else throw Error('Unknown check');
  });
}
if (require.main === module) runWindowCheck(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = error instanceof CarePageOwnerMismatch || error instanceof CareSnapshotUnavailable ? error.exitCode : 1;
});
