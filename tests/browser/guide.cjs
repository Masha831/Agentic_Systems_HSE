const assert=require('node:assert/strict');
const isolated=require('./isolated.cjs');
async function check(browser,root,tmp,width) {
  const p=await browser.newPage({viewport:{width,height:width===320?568:830},reducedMotion:'reduce'});
  p.setDefaultTimeout(5500);
  const errors=[],writes=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
    if(!r.request().url().startsWith(root+'/'))return r.abort();
    if(r.request().method()!=='GET')writes.push(r.request().method());
    return r.continue();
  });
  const fit=async()=>{
    await p.evaluate(()=>document.fonts.ready);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),p.url());
  };
  await p.goto(root);
  await p.click('.welcome-nav a[href="#/guide"]');
  await p.waitForSelector('.manual-index');
  await fit();
  assert.equal(await p.locator('.manual-row a .guide-art').count(),10);
  const links=await p.locator('.manual-row a').evaluateAll(as=>as.map(a=>a.hash));
  assert.equal(new Set(links).size,10);
  const pdf=await p.request.get(root+'/assets/pomnu-guide.pdf');
  assert(pdf.ok());
  assert.equal((await pdf.body()).subarray(0,5).toString(),'%PDF-');
  await p.click('.manual-start');
  for(const hash of links) {
    await p.waitForURL(root+'/'+hash);
    await p.waitForSelector('.lesson-copy');
    await fit();
    assert.equal(await p.locator('.lesson-copy li').count(),3);
    assert.equal(await p.locator('.lesson .guide-art').count(),1);
    if(hash.endsWith('/book')){
      await p.click('.lesson-copy a');
      await p.waitForSelector('.sample-reader');
      await p.click('.chapter-next [rel=next]');
      await p.waitForSelector('.chapter-next [rel=prev]');
      await p.click('.reader-controls > a');
      await p.waitForURL(root+'/'+hash);
    }
    if(hash.endsWith('/keeper')){
      await p.click('[data-action=guide-keeper]');
      await p.waitForSelector('#p-query');
      await p.keyboard.press('Escape');
      await p.waitForSelector('#sheet',{state:'hidden'});
    }
    if(links.indexOf(hash)>=5) {
      await p.click('.lesson-copy a');
      await p.waitForSelector('#p-body');
      assert(p.url().endsWith('/discover/'+hash.split('/').pop()));
      await p.goBack();
      await p.waitForURL(root+'/'+hash);
    }
    await p.click('.lesson-nav .btn');
  }
  await p.waitForSelector('.manual-index');
  await p.click('.manual-row a[href="#/guide/family"]');
  await p.click('.lesson-copy a');
  await p.waitForSelector('.tree-info');
  await p.click('[data-action=open-drawer]');
  await p.click('#drawerNav a[href="#/guide"]');
  await p.click('.manual-nav a[href="#/"]');
  await p.waitForSelector('.book-desk');
  assert.deepEqual(errors,[]);
  assert.deepEqual(writes,[]);
  console.log(width,'guide OK');
  await p.close();
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1});
