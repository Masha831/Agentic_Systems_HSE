const assert=require('node:assert/strict');
const isolated=require('./isolated.cjs');
async function check(browser,root,tmp,width) {
  const page=await browser.newPage({viewport:{width,height:width===320?640:780},reducedMotion:'no-preference'});
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().url().startsWith(root+'/')?r.continue():r.abort());
  await page.goto(root+'/#/');
  await page.waitForSelector('.red-cover');
  await page.evaluate(()=>document.fonts.ready);
  const name=await page.innerText('.cover-title');
  await page.click('.red-cover');
  await page.waitForSelector('.opening-stage');
  assert.equal(await page.textContent('.opening-stage .cover-title'),name);
  const seek=ratio=>page.evaluate(t=>{
    const stage=document.querySelector('.opening-stage');
    for(const a of stage.getAnimations({subtree:true})) {
      a.pause();
      a.currentTime=stage.getAnimations()[0].effect.getTiming().duration*t;
    }
    return getComputedStyle(stage.querySelector('.opening-board')).transform;
  },ratio);
  const a=await seek(.28);
  if(process.env.POMNU_SHOTS) await page.screenshot({path:process.env.POMNU_SHOTS+'/front-'+width+'.png'});
  const b=await seek(.58);
  assert.notEqual(a,b);
  if(process.env.POMNU_SHOTS) await page.screenshot({path:process.env.POMNU_SHOTS+'/back-'+width+'.png'});
  await page.evaluate(()=>document.querySelector('.opening-stage').getAnimations({subtree:true}).forEach(a=>a.play()));
  await page.waitForSelector('.opening-stage',{state:'detached'});
  await page.waitForSelector('#chTitle');
  await page.click('.reader-controls a');
  await page.click('.red-cover');
  await page.waitForSelector('.opening-stage');
  await page.goBack();
  await page.waitForSelector('.book-desk');
  assert.equal(await page.locator('.opening-stage').count(),0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.click('.red-cover');
  await page.waitForSelector('#chTitle');
  assert.equal(await page.locator('.opening-stage').count(),0);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(width,'OK');
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
