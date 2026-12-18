const assert = require('node:assert/strict');
const isolated = require('./isolated.cjs');

async function check(browser,root,tmp,width) {
  const page=await browser.newPage({viewport:{width,height:width===320?568:830},reducedMotion:'reduce'});
  page.setDefaultTimeout(5500);
  const errors=[],writes=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',route=>{
    const req=route.request();
    if (!req.url().startsWith(root+'/')) return route.abort();
    if (req.method()!=='GET') writes.push(req.method()+' '+req.url());
    return route.continue();
  });
  await page.goto(root);
  await page.waitForSelector('#welcome-title');
  await page.evaluate(()=>document.fonts.ready);
  const fit=async()=>{
    const rect=await page.locator('.welcome-book').boundingBox();
    const screen=page.viewportSize();
    assert(rect && rect.y>=0 && rect.y+rect.height<=screen.height+1,JSON.stringify({screen,rect}));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  await fit();
  assert(await page.isHidden('#ask-pomnu'));
  assert.equal(await page.locator('.daily-image,.me-name').count(),0);
  assert.equal(await page.locator('.welcome-how li').count(),3);
  if(width===1280){
    await page.setViewportSize({width:844,height:390});
    await fit();
    await page.setViewportSize({width:1280,height:830});
    for(const id of ['welcome-discover']){
      await page.click('[aria-controls='+id+']');
      await page.waitForFunction(id=>document.activeElement.id===id && document.getElementById(id).getBoundingClientRect().top<innerHeight,id);
    }
  }
  const questions=page.locator('.welcome-questions details');
  assert.equal(await questions.count(),5);
  for(const item of await questions.all()){
    await item.locator('summary').click();
    assert(await item.locator('p').isVisible());
    await item.locator('summary').click();
  }
  await page.click('.welcome-discover a');
  await page.waitForSelector('.tree-info');
  assert.equal(await page.innerText('.tree-info h1'),'Семья Орловых');
  await page.goBack();
  await page.click('.welcome-nav .brand');
  await page.waitForFunction(()=>scrollY===0);
  await page.click('.welcome-book a');
  await page.waitForSelector('.sample-reader');
  assert.equal(await page.locator('.opening-stage').count(),0);
  assert.equal(await page.innerText('#chTitle'),'Букет на вокзале');
  await page.click('.chapter-next [rel=next]');
  await page.waitForSelector('.chapter-next [rel=prev]');
  await page.click('.reader-controls > a');
  await page.waitForSelector('#welcome-title');
  if(width===1280) await page.emulateMedia({reducedMotion:'no-preference'});
  await page.click('.welcome-actions a[href*="sample"]');
  if(width===1280) {
    await page.waitForSelector('.opening-stage');
    await page.waitForSelector('.opening-stage',{state:'detached'});
  }
  for(let i=1;i<4;i++){
    await page.click('.chapter-next [rel=next]');
    await page.waitForURL('**/#/welcome/sample/'+(i+1));
  }
  await page.click('.chapter-next a[href="#/"]');
  await page.waitForSelector('.book-desk');
  assert.equal(await page.locator('.desk-actions button').count(),3);
  await page.click('[data-action=open-drawer]');
  await page.click('#drawerNav a[href="#/welcome"]');
  await page.waitForSelector('.welcome-hero');
  await page.click('.welcome-nav a[href="#/"]');
  await page.waitForSelector('.book-desk');
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(width,'welcome OK');
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
