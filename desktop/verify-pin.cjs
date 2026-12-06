// Run against the installed app in an isolated interactive Windows desktop.
const {join} = require('node:path');
const assert = require('node:assert/strict');
const {runInstalledVerification, runNativeChild} = require('./window-verification-entry.cjs');

function verify(args, drivers) {
  return runInstalledVerification('verify-pin', args, async (page, ticket) => {
    page.setDefaultTimeout(10000);
    const pin = page.getByRole('button', { name: '窗口置顶', exact: true });
    const waitForPin = value => page.waitForFunction(wanted => {
      const b = document.querySelector('button[aria-label="窗口置顶"]');
      return b && !b.disabled && b.getAttribute('aria-pressed') === String(wanted);
    }, value, {timeout:10000});
    const checkStack = mode => runNativeChild(ticket, 'verify-pin-z.ps1', [mode], 30000);
    await waitForPin(ticket.restored);
    assert.ok(await pin.evaluate(b => b.previousElementSibling?.getAttribute('aria-label')?.includes('主题')
      && b.nextElementSibling?.getAttribute('aria-label') === '收起为贴顶刘海'));
    if (!ticket.restored) {
      checkStack('normal');
      await pin.click();
      await waitForPin(true);
      await page.getByRole('button',{name:'收起为贴顶刘海'}).click();
      await page.getByRole('button',{name:/^速览运气通/}).press('Enter');
      await page.getByRole('button',{name:/^展开运气通/}).press('Enter');
      await waitForPin(true);
      checkStack('pinned');
      if (process.env.YUNQI_TEST_EVIDENCE) await page.screenshot({path:join(process.env.YUNQI_TEST_EVIDENCE,'pinned-light.png')});
      await page.getByRole('button',{name:'切换至深色主题'}).click();
      await page.locator('.theme-root[data-theme="dark"]').waitFor();
      await page.waitForFunction(() => !document.getAnimations().some(a =>
        a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity),
        undefined, { timeout: 5000, polling: 100 });
      await waitForPin(true);
      if (process.env.YUNQI_TEST_EVIDENCE) await page.screenshot({path:join(process.env.YUNQI_TEST_EVIDENCE,'pinned.png')});
    } else {
      checkStack('pinned');
      await pin.click();
      await waitForPin(false);
      checkStack('normal');
    }
    console.log(ticket.restored ? 'PASS restored pin, then unpinned' : 'PASS placement, initial pin, collapse/expand and theme change');
  }, drivers);
}

module.exports = {verify};
if (require.main === module) verify(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = error.exitCode ?? 1;
});
