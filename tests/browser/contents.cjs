const assert = require('node:assert/strict');
const isolated = require('./isolated.cjs');

async function check(browser,root,tmp,width) {
  const page=await browser.newPage({viewport:{width,height:760},reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  const errors=[], photos=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async r=>{
    const url=r.request().url();
    if (!url.startsWith(root+'/')) return r.abort();
    if (url.endsWith('/api/state')) {
      const response=await r.fetch();
      const state=await response.json();
      const story=state.stories.find(s=>s.id==='move'), draft=state.stories.find(s=>s.id==='baikal');
      const title='Долгая дорога к бабушкиному дому и что случилось с нами в первую зиму';
      state.stories.unshift({...story,id:'first',chapters:['start']},
        {...story,id:'second',chapters:['finish']},{...draft,id:'pending',title:'На даче'});
      state.chapters.start={...state.chapters.ch1,story:'first',title};
      state.chapters.finish={...state.chapters.ch2,story:'second',title:'Весной'};
      return r.fulfill({response,json:state});
    }
    if (/vologda|nevsky|envelope/.test(url)) photos.push(url);
    return r.continue();
  });
  const settle=()=>page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  });
  const entries=page.locator('.index-list > .index-chapters .index-entry');
  await page.goto(root+'/#/library');
  await entries.first().waitFor();
  await settle();
  assert.equal(await entries.count(),2);
  assert.equal(await page.locator('.index-entry:visible').count(),2);
  assert.equal(await page.locator('.index-entry:visible .index-folio').first().textContent(),'1');
  assert.equal(await page.locator('[data-folio="ch1"]').textContent(),'1');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(photos,[]);
  await page.click('[data-section=drafts] summary');
  assert.equal(await page.locator('[data-section=drafts] a').getAttribute('href'),'#/s/pending/talk');
  await page.fill('#book-search','Весной');
  await page.waitForSelector('.index-results a[href$="/chapter/finish"]');
  await page.fill('#book-search','');
  const sizes=width===1280?[[1280,760],[1024,600],[844,390],[1280,830]]:[[width,760]];
  const numbers=[];
  for (const [w,h] of sizes) {
    await page.setViewportSize({width:w,height:h});
    await settle();
    numbers.push(Number(await entries.nth(1).locator('.index-folio').textContent()));
  }
  await entries.first().click();
  await page.waitForSelector('.book-leaf');
  await page.evaluate(async()=>Promise.all(Array.from(document.querySelectorAll('.book-leaf img'),img=>{
    img.loading='eager';
    return img.decode();
  })));
  for (const [i,[w,h]] of sizes.entries()) {
    await page.setViewportSize({width:w,height:h});
    await settle();
    const pages=await page.locator('.book-leaf').count();
    assert.equal(numbers[i],pages+1,'First page after '+pages+' pages at '+w+'×'+h);
  }
  await page.click('.reader-menu > summary');
  await page.click('.reader-panel a[href="#/library"]');
  await entries.nth(1).click();
  await page.waitForSelector('#chTitle');
  await settle();
  assert.equal(await page.innerText('#chTitle'),'Весной');
  assert.equal(await page.locator('.leaf-number').first().textContent(),String(numbers.at(-1)));
  await page.click('.chapter-next [rel=prev]');
  await page.waitForSelector('[data-chapter=start]');
  assert.equal(await page.locator('.leaf-number').first().textContent(),'1');
  await page.click('.chapter-next [rel=next]');
  await page.waitForSelector('[data-chapter=finish]');
  assert.equal(await page.innerText('#chTitle'),'Весной');
  assert.equal(await page.locator('.chapter-next [rel=next]').count(),0);
  assert.deepEqual(errors,[]);
  console.log(width,'OK',numbers);
  await page.close();
}

isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
