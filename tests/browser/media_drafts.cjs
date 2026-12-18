const assert = require('node:assert/strict');
const path = require('node:path');
const isolated = require('./isolated.cjs');

async function check(browser, root, tmp, width) {
  const ctx=await browser.newContext({viewport:{width,height:800}});
  ctx.setDefaultTimeout(5500);
  await ctx.route('**/*',r=>r.request().url().startsWith(root+'/')?r.continue():r.abort());
  const open=async()=>{
    const page=await ctx.newPage();
    await page.goto(root+'/#/s/move/talk');
    await page.waitForSelector('#recorder');
    return page;
  };
  const voice=await open(), photo=await open();
  await voice.setInputFiles('#audioUpload',path.join(tmp,'silent.wav'));
  await voice.waitForSelector('#draft');
  const image=await photo.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=80; canvas.height=60;
    canvas.getContext('2d').fillRect(0,0,80,60);
    return canvas.toDataURL().split(',')[1];
  });
  await photo.click('.extra-options summary');
  const chooser=photo.waitForEvent('filechooser');
  await photo.click('[data-action=attach]');
  await (await chooser).setFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
  const picture='.memory-photo img';
  const src=await photo.getAttribute(picture,'src');
  await photo.waitForFunction(async()=>!!(await PomnuVoice.draft('get','move'))?.photo);
  await voice.reload();
  assert.equal(await voice.inputValue('#draft'),'');
  assert.equal(await voice.locator(picture).count(),0);
  assert.equal(await voice.locator('.recording-copy').count(),1);
  await photo.reload();
  assert.equal(await photo.getAttribute(picture,'src'),src);
  assert.equal(await photo.locator('.recording-copy').count(),0);
  const blank=await open();
  await blank.click('[data-action=rec-type]');
  await blank.fill('#typed','Черновик');
  await blank.fill('#typed','');
  await blank.evaluate(()=>PomnuVoice.draft('get','move'));
  await blank.close();
  await photo.close();
  await voice.close();
  const tabs=[await open(),await open()];
  const states=await Promise.all(tabs.map(p=>p.evaluate(async()=>{
    const d=await PomnuVoice.draft('get','move');
    return d?.photo?.src || (d?.blob?.size && d.audio?'audio':'empty');
  })));
  assert.deepEqual([...states].sort(),[src,'audio'].sort());
  const withPhoto=tabs[states.indexOf(src)];
  await withPhoto.setInputFiles('#audioUpload',path.join(tmp,'silent.wav'));
  await withPhoto.waitForSelector('#draft');
  await withPhoto.click('[data-action=rec-again]');
  await withPhoto.waitForSelector('[data-action=rec-type]');
  await withPhoto.reload();
  assert.equal(await withPhoto.getAttribute(picture,'src'),src);
  assert.equal(await withPhoto.locator('.recording-copy').count(),0);
  await ctx.close();
  console.log(width,'OK');
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
