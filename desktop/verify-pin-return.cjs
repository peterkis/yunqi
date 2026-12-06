// Installed desktop regression. Drive the header, tray menu and cursor in the isolated guest.
const {join} = require('node:path');
const assert = require('node:assert/strict');
const {runInstalledVerification, runNativeChild} = require('./window-verification-entry.cjs');

function verify(args, drivers) {
  return runInstalledVerification('verify-pin-return', args, async (page, ticket) => {
    const phase = ticket.argument;
    const mouse = action => runNativeChild(ticket, 'verify-floating.ps1', ['-Phase', action], 45000);
    const tray = action => runNativeChild(ticket, 'verify-edge-menu.ps1', ['-Action', action], 45000);
    const stack = mode => runNativeChild(ticket, 'verify-pin-z.ps1', [mode], 45000);
    const button=page.getByRole('button',{name:'窗口置顶',exact:true});
    const pressed=value=>page.waitForFunction(v=>{
      const b=document.querySelector('button[aria-label="窗口置顶"]');
      return b && !b.disabled && b.getAttribute('aria-pressed')===String(v);
    },value,{timeout:8000});
    const toggle=async value=>{await pressed(!value);await button.click();await pressed(value);};
    const pictures=async stage=>{
      const root=page.locator('.theme-root');
      for(const theme of ['light','dark','light']){
        if(await root.getAttribute('data-theme')!==theme) await page.getByRole('button',{name:/切换至.*主题/}).click();
        await page.locator('.theme-root[data-theme="'+theme+'"]').waitFor();
        await page.waitForFunction(()=>!document.getAnimations().some(a=>a.playState==='running' && a.effect?.getTiming().iterations!==Infinity),undefined,{polling:100,timeout:5000});
        const grip = page.getByRole('button',{name:'调整窗口高度',exact:true});
        const box=await grip.boundingBox(); assert.ok(box);
        if(stage==='after') assert.equal(await grip.evaluate(b=>getComputedStyle(b).backgroundColor),'rgba(0, 0, 0, 0)');
        await page.screenshot({path:join(process.env.YUNQI_TEST_EVIDENCE,stage+'-'+theme+'.png'),clip:{x:box.x,y:box.y-40,width:box.width,height:40+box.height},animations:'disabled'});
      }
    };
    if (phase==='legacy'){
      await pressed(false); await pictures('before'); mouse('Dock'); mouse('Hover');
      await toggle(true); mouse('WaitHidden'); console.log('Reproduced 0.1.6 pinned auto-hide');
    } else if (phase==='upgrade'){
      await pressed(true); mouse('WaitVisible'); stack('pinned'); tray('AssertOff'); await pictures('after');
      await toggle(false); mouse('WaitHidden'); tray('AssertOn'); mouse('Hover');
      await toggle(true); mouse('WaitVisible'); tray('AssertOff'); stack('pinned');
      const height=await page.evaluate(()=>innerHeight);
      await page.getByRole('button',{name:'调整窗口高度'}).press('ArrowUp');
      await page.waitForFunction(h=>innerHeight<h,height,{timeout:5000});
      await toggle(false); mouse('WaitHidden'); mouse('Hover');
      await toggle(true); mouse('MovePinned'); stack('pinned');
      console.log('PASS dock -> pin -> dock, then dragged while pinned');
    } else if (phase === 'docked-edit') {
      await pressed(false);
      mouse('Hover');
      await page.getByRole('link', { name: '先天对照', exact: true }).click();
      const age = page.getByRole('textbox', { name: '年龄', exact: true });
      await age.focus();
      mouse('WaitVisible');
      await age.press('3');
      assert.equal(await age.inputValue(), '3');
      await page.getByRole('link', { name: '当下运气', exact: true }).click();
      mouse('WaitHidden');
      console.log('PASS docked editor accepts input outside the window and folds after focus leaves');
    } else if(phase==='restart'){
      await pressed(true); mouse('MovedVisible'); stack('pinned'); tray('AssertOff');
      await toggle(false); mouse('MovedVisible'); stack('normal'); tray('AssertOn');
      await toggle(true); await toggle(false); mouse('MovedVisible'); tray('AssertOn');
      tray('Disable'); await toggle(true); await toggle(false); tray('AssertOff'); mouse('MovedVisible');
      await toggle(true); tray('Enable'); await pressed(false); tray('AssertOn'); mouse('MovedVisible');
      mouse('Dock'); mouse('Hover'); await toggle(true); mouse('WaitVisible');
      tray('Enable'); await pressed(false); mouse('WaitHidden'); mouse('Hover'); mouse('Undock');
      console.log('PASS moved position across restart, both floating origins, explicit tray override and re-docking');
    } else throw new Error('Unknown test phase');
  }, drivers);
}

module.exports = {verify};
if (require.main === module) verify(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = error.exitCode ?? 1;
});
