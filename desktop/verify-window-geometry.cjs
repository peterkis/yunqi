// Drive ordinary UI actions against the installed WebView, for the native Windows test.
const {chromium} = require('playwright-core');
const {setTimeout:delay} = require('node:timers/promises');
(async () => {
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
    }else if(op==='collapse'){
      await page.getByRole('button',{name:'收起为贴顶刘海',exact:true}).click();
      await page.locator('.yqt-notch[data-state="compact"]').waitFor();
    }else if(op==='expand'){
      const compact=page.getByRole('button',{name:/^速览运气通/});
      if(await compact.isVisible()) await compact.press('Enter');
      await page.getByRole('button',{name:/^展开运气通/}).press('Enter');
      await page.getByRole('button',{name:'收起为贴顶刘海',exact:true}).waitFor();
    }else if(op==='preview-settled'){
      await page.waitForFunction(() => {
        const notch=document.querySelector('.yqt-notch[data-state="preview"]');
        return notch && Math.abs(notch.getBoundingClientRect().width-348)<0.05;
      });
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
})().catch(e=>{console.error(e.message);process.exitCode=1});
