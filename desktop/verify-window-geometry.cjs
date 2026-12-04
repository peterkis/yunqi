// Drive ordinary UI actions against the installed WebView, for the native Windows test.
const {chromium} = require('playwright-core');
const {setTimeout:delay} = require('node:timers/promises');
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

// Observe the real WebView viewport across the hover boundaries, including a
// transient size that could be missed by checking only the two endpoint sizes.
async function watchNotchViewport(page) {
  await page.evaluate(() => {
    const width = innerWidth, height = innerHeight;
    let changed;
    const check = () => {
      if (innerWidth !== width || innerHeight !== height) changed ??= [innerWidth, innerHeight];
    };
    addEventListener('resize', check);
    window.finishNotchViewportCheck = () => {
      check();
      removeEventListener('resize', check);
      delete window.finishNotchViewportCheck;
      return changed ?? null;
    };
  });
}

async function checkNotchViewport(page) {
  const changed = await page.evaluate(() => window.finishNotchViewportCheck());
  if (changed) throw Error('Notch WebView resized during hover: ' + changed.join('x'));
}

module.exports = { waitForNotch, watchNotchViewport, checkNotchViewport };

async function run() {
  let browser;
  for (let i=0;i<70 && !browser;i++) {
    try { browser=await chromium.connectOverCDP(process.env.YUNQI_TEST_DEBUG_ENDPOINT || 'http://127.0.0.1:19382',{timeout:1500}); }
    catch { await delay(250); }
  }
  if (!browser) throw Error('WebView unavailable');
  try {
    let page;
    for(let i=0;i<100 && !page;i++) {
      page=browser.contexts().flatMap(c=>c.pages()).find(p=>new URL(p.url()).hostname==='tauri.localhost');
      if(!page) await delay(150);
    }
    if (!page) throw Error('No local sidebar page');
    page.setDefaultTimeout(8000);
    const op=process.argv[2];
    // The Legacy phase runs against an installed pre-notch binary to seed its old position.
    if(op==='legacy-collapse'){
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
      const compact=page.getByRole('button',{name:/^速览运气通/});
      if(await compact.isVisible()) await compact.press('Enter');
      await page.getByRole('button',{name:/^展开运气通/}).press('Enter');
      await page.getByRole('button',{name:'收起为贴顶刘海',exact:true}).waitFor();
    }else if(['preview-settled','compact-settled','care-settled'].includes(op)){
      await waitForNotch(page, op.split('-')[0]);
      if(op==='care-settled'){
        const note=page.locator('.yqt-notch__care-message');
        await note.waitFor();
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.yqt-notch__care')).opacity === '1');
        if(!(await note.textContent()).trim()) throw Error('The care row is empty');
      }
    }else if(op==='care-watch'){
      await page.evaluate(() => {
        const log = [];
        for (const name of ['pointerenter','pointermove','pointerleave','focusin','focusout','blur','resize','visibilitychange']) {
          addEventListener(name, event => {
            const notch = document.querySelector('.yqt-notch');
            if(log.length < 300)log.push({name, target:event.target.tagName, x:event.clientX, y:event.clientY,
              time:performance.now(), state:notch?.dataset.state, hover:notch?.matches(':hover'), visible:document.visibilityState});
          }, true);
        }
        window.nativeCareInput = log;
      });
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
    }else if(op==='watch-viewport'){
      await watchNotchViewport(page);
    }else if(op==='check-viewport'){
      await checkNotchViewport(page);
    }else if(op==='restored'){
      await page.getByRole('button',{name:'收起为贴顶刘海',exact:true}).waitFor();
    }else if(op==='dark'||op==='light'){
      if(await page.locator('.theme-root').getAttribute('data-theme')!==op)
        await page.getByRole('button',{name:/切换至.*主题/}).click();
      await page.locator('.theme-root[data-theme="'+op+'"]').waitFor();
    }else if(op==='ready'){
      await page.getByRole('region',{name:'当步运',exact:true}).waitFor();
    }else throw Error('Unknown check');
  }finally{await browser.close();}
}
if (require.main === module) run().catch(e=>{console.error(e.message);process.exitCode=1});
