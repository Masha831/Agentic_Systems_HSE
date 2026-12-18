const assert = require('node:assert/strict');
const isolated = require('./isolated.cjs');

async function check(browser,root,tmp,width) {
  const height=width===320?640:830;
  const page=await browser.newPage({viewport:{width,height}});
  page.setDefaultTimeout(6000);
  await page.route('**/*',r=>r.request().url().startsWith(root+'/')?r.continue():r.abort());
  async function view(hash,selector) {
    await page.goto(root+'/'+hash);
    await page.waitForSelector(selector);
    await page.evaluate(()=>document.fonts.ready);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),hash);
  }
  async function inFrame(selector) {
    const box=await page.locator(selector).boundingBox();
    assert(box && box.y>=0 && box.y+box.height<=height+1,selector);
    return box;
  }
  await view('#/','.red-cover');
  await inFrame('.red-cover');
  for(const mode of ['voice','text','photo']) await inFrame('[data-mode='+mode+']');
  const compact=width===1280?{width:844,height:390}:{width,height:568};
  await page.setViewportSize(compact);
  await inFrame('.red-cover');
  assert(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1));
  await page.setViewportSize({width,height});
  await page.click('.red-cover');
  await page.waitForSelector('.book-leaf');
  assert.equal(await page.innerText('#chTitle'),'Отъезд');
  await page.click('.chapter-next [rel=next]');
  await page.waitForSelector('.chapter-next [rel=prev]');
  const second=page.url();
  await page.click('.reader-controls a');
  await page.waitForSelector('.red-cover');
  await page.reload();
  assert.equal((await page.innerText('.cover-open')).trim(),'Читать дальше');
  await page.click('.red-cover');
  await page.waitForSelector('#chTitle');
  assert.equal(page.url(),second);
  await page.click('.chapter-next [rel=prev]');
  await page.waitForSelector('.chapter-next [rel=next]');
  await view('#/s/move/talk','[data-action=rec-start]');
  const question=await inFrame('#qText');
  const transcript=await inFrame('#transcript');
  assert(width>760?transcript.x+transcript.width<=question.x:question.y+question.height<=transcript.y);
  await page.click('.extra-options summary');
  await inFrame('[data-action=attach]');
  await inFrame('[data-action=audio-upload]');
  await page.keyboard.press('Escape');
  await inFrame('.extra-options summary');
  const mic=await inFrame('[data-action=rec-start]');
  const clip=await inFrame('.extra-options summary');
  assert(Math.abs(mic.y-clip.y)<2 && clip.x-mic.x-mic.width<=16);
  assert(mic.y-transcript.y-transcript.height<=12);
  assert.equal(await page.locator('.rec-row > button').count(),1);
  await page.click('.first-line');
  const writer=page.locator('#typed');
  assert(await writer.evaluate(el=>document.activeElement===el && getComputedStyle(el).borderTopWidth==='0px'));
  const save=await inFrame('[data-action=save-typed]');
  assert(Math.abs(save.y-(await inFrame('.extra-options summary')).y)<=4);
  await writer.fill('Я помню этот день. '.repeat(80));
  assert(await writer.evaluate(el=>el.scrollHeight>el.clientHeight && el.scrollWidth<=el.clientWidth+1));
  assert(await page.locator('[data-action=rec-idle]').isDisabled());
  await writer.fill('');
  await page.click('[data-action=rec-idle]');
  await inFrame('[data-action=rec-start]');
  await view('#/s/move/chapter/ch1','#chTitle');
  await page.click('.reader-menu > summary'); await inFrame('[data-action=chapter-sources]');
  const leaves=page.locator('.book-leaf');
  const left=await leaves.first().boundingBox(), right=await leaves.nth(1).boundingBox();
  assert(width>820 ? right.x>left.x && right.y===left.y : right.y>left.y);
  assert(await page.locator('.print-mount img').count()>=1);
  if (width===1280) {
    await page.keyboard.press('Escape');
    const content=()=>page.locator('.book-leaf > :not(.leaf-number)').allTextContents();
    const original=await content();
    for (const viewport of [{width:1440,height:812},{width:1024,height:600},compact,{width,height}]) {
      await page.setViewportSize(viewport);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
      const geometry=await page.evaluate(()=>Array.from(document.querySelectorAll('.book-spread'),s=>{
        const rect=s.getBoundingClientRect();
        return [rect.left,innerWidth-rect.right,rect.top+scrollY,rect.height];
      }));
      for(const [index,[left,right,y,h]] of geometry.entries()) {
        assert(left>=8 && right>=8 && y>=8);
        assert(y+h+48<=(index+1)*viewport.height+1,JSON.stringify({viewport,geometry}));
      }
      assert(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight*document.querySelectorAll('.book-spread').length+1));
      assert.deepEqual(await content(),original);
    }
  }
  await view('#/library','.sample-link');
  await page.click('.sample-link');
  const titles=['Букет на вокзале','Книга с карманом','На другом берегу','Снимок для мамы'];
  if(width===1280) await page.setViewportSize({width:1359,height:773});
  for(const [i,title] of titles.entries()) {
    await page.getByRole('heading',{name:title,exact:true}).waitFor();
    assert.equal(await page.innerText('#chTitle'),title);
    assert((await page.innerText('.sample-reader')).length>1500);
    assert.equal(await page.locator('.sample-reader .reference').count(),0);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(width===1280) assert.equal(await page.locator('.book-spread').count(),1);
    if(i<3) await page.click('.chapter-next [rel=next]');
  }
  await page.click('.chapter-next [rel=prev]');
  await page.getByRole('heading',{name:titles[2],exact:true}).waitFor();
  assert.equal(await page.innerText('#chTitle'),titles[2]);
  await page.close();
  console.log(width,height,'OK');
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
