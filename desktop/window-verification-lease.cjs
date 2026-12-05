const {openSync, readFileSync, closeSync} = require('node:fs');
const {join} = require('node:path');

class CarePageOwnerMismatch extends Error {
  exitCode = 86;
}

// A read handle pins the Windows delete-on-close lease for the *entire* command,
// including queued page selection, writes and disconnect. Never create or unlink it here.
async function withWindowVerificationLease(processId, runId, verify, directory) {
  if (!Number.isSafeInteger(processId) || processId <= 0 || !runId)
    throw Error('A host PID and window verification run ID are required');
  const root = directory ?? join(process.env.LOCALAPPDATA, 'YunQi', 'window-verification');
  let handle;
  try {
    handle = openSync(join(root, `${processId}.lease`), 'r');
  } catch (cause) {
    if (cause.code === 'ENOENT') throw new CarePageOwnerMismatch(`No current verification lease for PID ${processId}.`, {cause});
    throw cause;
  }
  try {
    const ticket = JSON.parse(readFileSync(handle, 'utf8'));
    if (ticket.processId !== processId || ticket.runId !== runId)
      throw new CarePageOwnerMismatch(`The verification lease for PID ${processId} does not belong to run ${runId}.`);
    if (typeof ticket.generation !== 'string' || !/^[0-9a-f]{16}$/.test(ticket.generation))
      throw Error('Invalid host verification generation');
    return await verify(ticket.generation);
  } finally { closeSync(handle); }
}

module.exports = {withWindowVerificationLease, CarePageOwnerMismatch};
