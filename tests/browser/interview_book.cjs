const assert = require('node:assert/strict');
const path = require('node:path');
const isolated = require('./isolated.cjs');

async function check(browser, root, tmp, width) {
  const page = await browser.newPage({viewport:{width,height:750}});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/*', r=>r.request().url().startsWith(root+'/') ? r.continue() : r.abort());
  const click = action=>page.click('[data-action="'+action+'"]');
  const checkWidth = async stage=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),stage);
  const written = 'В детстве мы с бабушкой Анной жили в Казани. В саду росла яблоня.';
  const spoken = 'В конце августа мы собирали яблоки и варили варенье.';
  try {
    await page.goto(root);
    await page.click('.welcome-hero .welcome-start');
    await page.click('[data-mode=text]');
    await page.fill('#typed',written);
    await checkWidth('typing');
    await click('save-typed');
    await page.waitForSelector('[data-action=finish]:enabled');
    await page.click('.extra-options summary');
    const chooser = page.waitForEvent('filechooser');
    await click('audio-upload');
    await (await chooser).setFiles(path.join(tmp,'silent.wav'));
    await page.waitForSelector('#draft');
    assert.equal(await page.inputValue('#draft'),'');
    await page.reload();
    await page.waitForSelector('#draft');
    assert.equal(await page.inputValue('#draft'),'');
    assert.equal(await page.locator('.recording-copy').count(),1);
    await page.fill('#draft',spoken);
    await checkWidth('audio review');
    // The server saved the recording, but the browser missed its confirmation.
    await page.route('**/answers',async route=>{
      const response=await route.fetch();
      assert(response.ok());
      await route.abort();
    },{times:1});
    await click('save-answer');
    await page.waitForSelector('#draft[readonly]');
    await page.reload();
    await page.waitForSelector('#draft[readonly]');
    assert.equal(await page.inputValue('#draft'),spoken);
    assert.equal(await page.locator('.noted').count(),0);
    assert.equal(await page.locator('[data-action=rec-again]').count(),0);
    assert.equal(await page.locator('.recording-copy').count(),1);
    await checkWidth('retry recording');
    if(process.env.POMNU_SHOTS) await page.screenshot({path:process.env.POMNU_SHOTS+'/retry-'+width+'.png'});
    await click('save-answer');
    await page.waitForSelector('[data-action=finish]:enabled');
    assert.equal(await page.locator('.noted').filter({hasText:spoken}).count(),1);
    await page.waitForSelector('#draft',{state:'detached'});
    await click('finish');
    if (width!==1280) await page.evaluate(blockState=>{
      const send=window.fetch;
      let lost=false;
      window.fetch=async(url,options)=>{
        if (lost && blockState && url==='/api/state') throw Error('offline');
        const response=await send(url,options);
        if (!lost && url.includes('/chapters') && response.ok) {
          window.savedChapter=(await response.json()).chapterId;
          lost=true;
          throw Error('lost confirmation');
        }
        return response;
      };
    },width===390);
    await click('assemble');
    if (width===390) await click('assemble');
    await page.waitForSelector('#chTitle');
    if (width!==1280) assert.equal(await page.evaluate(()=>location.hash.endsWith('/'+window.savedChapter)),true);
    await page.reload();
    await page.waitForSelector('#chTitle');
    await checkWidth('chapter');
    const personalChapter=page.url();
    await page.goto(root+'/#/s/move/chapter/ch1');
    await page.waitForSelector('#chTitle:text-is("Отъезд")');
    await page.click('.reader-controls a');
    await page.click('.red-cover');
    await page.waitForSelector('#chTitle');
    assert.equal(page.url(),personalChapter);
    await page.click('.reader-menu > summary'); await click('chapter-sources');
    const sources = page.locator('#sheet [data-action=source]');
    assert.equal(await sources.count(),2);
    const ids = await sources.evaluateAll(buttons=>buttons.map(b=>b.dataset.src));
    await page.keyboard.press('Escape');
    for(const [index,id] of ids.entries()){
      await page.locator('.reference[data-src="'+id+'"]').first().click();
      assert.equal(await page.innerText('#sheet .src-text .read'),[written,spoken][index]);
      assert.equal(await page.locator('#sheet .recording-copy').count(),index);
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(errors,[]);
    console.log(width,'OK');
  } catch(e) {
    console.error((await page.innerText('body')).slice(-640),errors);
    throw e;
  } finally { await page.close(); }
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
