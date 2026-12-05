// Replay messages that a recording host already admitted. A test can issue A,
// deliver B, then deliver A to exercise late page delivery independently of the OS lock.
function recordingHostTickets(hostPid) {
  const issued = new Map();
  function issue(id) {
    if (!issued.has(id)) issued.set(id, (issued.size + 1).toString(16).padStart(16, '0'));
  }
  function replay(pid, id, visit) {
    if (pid !== hostPid || !issued.has(id)) throw Error('No such recorded host ticket');
    return visit(issued.get(id));
  }
  return {issue, replay};
}

module.exports = {recordingHostTickets};

// Windows interop fixture. The only "page" operation is a file acknowledgement;
// this process does not load a browser or contact a debug endpoint.
if (require.main === module) {
  const {join} = require('node:path');
  const {writeFileSync, existsSync} = require('node:fs');
  const {setTimeout: delay} = require('node:timers/promises');
  const {runWindowCheck} = require('./verify-window-geometry.cjs');
  const [profile, marker, ...args] = process.argv.slice(2);
  process.env.LOCALAPPDATA = profile;
  const directory = join(profile,'YunQi','window-verification');
  const id = args.find(arg => arg.startsWith('--watch-run=')).slice('--watch-run='.length);
  runWindowCheck(['ready', ...args], async () => {
    writeFileSync(join(directory, marker + '.entered'), id, {flag: 'wx'});
    const deadline = performance.now() + 20000;
    while (!existsSync(join(directory, marker + '.finish'))) {
      if (performance.now() >= deadline) throw Error('Timed out waiting for the recording fixture');
      await delay(10);
    }
  }).catch(error => { console.error(error.message); process.exitCode = error.exitCode ?? 1; });
}
