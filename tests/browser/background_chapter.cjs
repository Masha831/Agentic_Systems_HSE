const assert = require('node:assert/strict');
const isolated = require('./isolated.cjs');

async function check(browser,root,tmp,width) {
  const page=await browser.newPage({viewport:{width,height:760}});
  page.setDefaultTimeout(5500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().url().startsWith(root+'/')?r.continue():r.abort());
  await page.addInitScript(()=>{
    const send=window.fetch;
    window.fetch=async(url,options)=>{
      const response=await send(url,options);
      if (url.includes('/chapters?session=') && response.ok) {
        window.readyId=(await response.clone().json()).chapterId;
        await new Promise(resolve=>window.finishChapter=resolve);
      }
      return response;
    };
  });
  const click=action=>page.click('[data-action="'+action+'"]');
  await page.goto(root+'/#/');
  await page.click('[data-mode=text]');
  await page.fill('#typed','Летом мы ездили в деревню за яблоками.');
  await click('save-typed');
  await click('finish');
  await click('assemble');
  await page.waitForFunction(()=>!!window.finishChapter);
  const talk=page.url();
  if(width===320) await page.keyboard.press('Escape');
  else await page.click('#confirmDialog [data-action=close-dialog]');
  await page.waitForSelector('#confirmDialog',{state:'hidden'});
  const draft='Другая история, которую пока не закончили.';
  if(width===390){
    await page.goto(root+'/#/s/move/talk');
    await click('rec-type');
    await page.fill('#typed',draft);
  }
  if(width===1280){
    await page.goto(root+'/#/library');
    await page.fill('#book-search','Казань');
  }
  await page.evaluate(()=>window.finishChapter());
  await page.waitForFunction(()=>document.querySelector('#toasts')?.textContent.includes('Глава собрана'));
  if(width===390){
    assert.equal(page.url(),root+'/#/s/move/talk');
    assert.equal(await page.inputValue('#typed'),draft);
  } else if(width===1280){
    assert.equal(await page.inputValue('#book-search'),'Казань');
    await page.fill('#book-search','');
    const ready=await page.evaluate(()=>window.readyId);
    await page.waitForSelector('.index-story a[href$="/chapter/'+ready+'"]');
  } else {
    assert.equal(page.url(),talk);
    await page.click('#main a[href*="/chapter/"]');
    await page.waitForSelector('#chTitle');
    assert(await page.evaluate(()=>location.hash.endsWith('/'+window.readyId)));
  }
  assert.deepEqual(errors,[]);
  console.log(width,'OK');
  await page.close();
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
