// Requires the installed WebView2 to be running with the engineering CDP port.
const {runInstalledVerification} = require('./window-verification-entry.cjs');

function verify(args, drivers) {
  return runInstalledVerification('verify-update-installed', args, async page => {
    await page.bringToFront();
    await page.getByRole('button', { name: '下次启动时安装' }).click({ timeout: 10000 });
    await page.getByText('已预约下次启动时安装').waitFor({ timeout: 10000 });
  }, drivers);
}

module.exports = {verify};
if (require.main === module) verify(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = error.exitCode ?? 1;
});
