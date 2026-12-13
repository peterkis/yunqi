const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

// Only a directory successfully created here can acquire a cleanup handle.
// The caller owns the parent, which also contains the other benchmark runs.
async function createProfile(root, round, label) {
  assert.ok(Number.isSafeInteger(round) && round > 0);
  assert.ok(label === 'old' || label === 'rust');
  const dir = path.join(await fs.realpath(root), round + '-' + label);
  await fs.mkdir(dir);
  const owner = await fs.lstat(dir, { bigint: true });
  assert.ok(owner.isDirectory() && !owner.isSymbolicLink());

  async function inspect() {
    const current = await fs.lstat(dir, { bigint: true });
    assert.ok(current.isDirectory() && current.dev === owner.dev && current.ino === owner.ino,
      'The test profile directory was replaced');
    const directories = [dir];
    const files = [];
    for (const folder of directories) {
      assert.equal(await fs.realpath(folder), folder, 'Unexpected profile directory link');
      for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
        const item = path.join(folder, entry.name);
        assert.equal(path.dirname(item), folder);
        if (entry.isDirectory()) directories.push(item);
        else if (entry.isFile()) files.push(item);
        else throw new Error('Unexpected link or special file in the test profile');
      }
    }
    return { directories, files };
  }

  async function dispose() {
    // WebView2 may briefly hold a file open after the application exits.
    for (let attempt = 0; ; attempt++) {
      try {
        const { directories, files } = await inspect();
        for (const file of files) {
          assert.equal(await fs.realpath(file), file, 'Unexpected profile file link');
          await fs.unlink(file);
        }
        for (const folder of directories.toReversed()) {
          assert.equal(await fs.realpath(folder), folder, 'Unexpected profile directory link');
          await fs.rmdir(folder); // Empty directories only.
        }
        return;
      } catch (error) {
        // WebView2 can remove its lockfile after enumeration. Recheck the
        // owner and rescan from scratch when a descendant has disappeared.
        const vanished = error.code === 'ENOENT' && error.path?.startsWith(dir + path.sep);
        if (attempt >= 6 || (!vanished && !['EBUSY', 'ENOTEMPTY', 'EPERM'].includes(error.code))) throw error;
        await delay(250 * (attempt + 1));
      }
    }
  }
  return { dir, dispose };
}

module.exports = { createProfile };
