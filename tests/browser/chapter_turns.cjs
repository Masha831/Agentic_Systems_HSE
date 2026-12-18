const assert=require('node:assert/strict');
const isolated=require('./isolated.cjs');

async function check(browser,root,tmp,width) {
  const p=await browser.newPage({viewport:{width,height:740},hasTouch:true});
  const errors=[], writes=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(5000);
  await p.route('**/*',route=>{
    const req=route.request();
    if(!req.url().startsWith(root+'/'))return route.abort();
    if(req.method()!=='GET')writes.push(req.url());
    return route.continue();
  });
  const sample=root+'/#/welcome/sample/';
  const chapter=async i=>{
    await p.waitForURL(sample+i);
    await p.waitForFunction(i=>document.querySelector('#main .book-title small')?.textContent.includes('Глава '+i+' из'),i);
    assert.equal(await p.locator('.turn-stage').count(),0);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  await p.goto(sample+1);
  await chapter(1);
  assert.equal(await p.locator('.chapter-edge.prev').count(),0);
  await p.keyboard.press('ArrowLeft');
  await chapter(1);
  await p.click('.reader-menu > summary');
  await p.keyboard.press('ArrowRight');
  await chapter(1);
  await p.keyboard.press('Escape');
  await p.keyboard.press('ArrowRight');
  await chapter(2);
  await p.click('.chapter-edge.prev');
  await chapter(1);

  const rect=await p.locator('.chapter-edge.next').boundingBox();
  const x=rect.x+rect.width/2, y=rect.y+rect.height/2;
  await p.mouse.move(x,y);
  await p.mouse.down();
  await p.mouse.move(x-width*.28,y,{steps:4});
  await p.waitForSelector('.turn-stage');
  assert.equal(await p.locator('#chTitle').count(),1);
  assert.equal(p.url(),sample+1);
  await p.mouse.move(x-5,y,{steps:3});
  await p.mouse.up();
  await p.waitForSelector('.turn-stage',{state:'detached'});
  await chapter(1);

  if(width<820 && browser.browserType().name()==='chromium') {
    const c=await p.context().newCDPSession(p);
    const touch=(type,x,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y}]:[]});
    async function swipe(left) {
      const from=width*(left?.85:.15), step=width*(left?-.1:.1);
      await touch('touchStart',from,260);
      for(let i=1;i<=6;i++)await touch('touchMove',from+step*i,260);
      await p.waitForSelector('.turn-stage');
      await touch('touchEnd');
    }
    await swipe(true);
    await chapter(2);
    await swipe(false);
    await chapter(1);
    await touch('touchStart',150,430);
    await touch('touchMove',148,300);
    await touch('touchMove',150,180);
    await touch('touchEnd');
    await p.waitForFunction(()=>scrollY>0);
    await chapter(1);
    await c.detach();
  }
  await p.locator('#main .chapter-inner').dispatchEvent('wheel',{deltaX:95,deltaY:2});
  await chapter(2);
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.click('.chapter-edge.next');
  await chapter(3);
  await p.keyboard.press('ArrowRight');
  await chapter(4);
  assert.equal(await p.locator('.chapter-edge.next').count(),0);
  await p.keyboard.press('ArrowRight');
  await chapter(4);

  await p.goto(root+'/#/s/move/chapter/ch1');
  await p.waitForSelector('[data-chapter=ch1]');
  await p.click('.reader-menu > summary');
  await p.click('[data-action=toggle-edit]');
  await p.keyboard.press('ArrowRight');
  assert(p.url().endsWith('/ch1'));
  assert.equal(await p.locator('.chapter-edge').count(),0);
  await p.click('.reader-menu > summary');
  await p.click('[data-action=toggle-edit]');
  await p.click('.reference');
  await p.waitForSelector('#sheet[open]');
  await p.keyboard.press('ArrowRight');
  assert(p.url().endsWith('/ch1'));
  await p.keyboard.press('Escape');
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.click('.chapter-edge.next');
  await p.waitForSelector('#main [data-chapter=ch2]');
  await p.keyboard.press('ArrowLeft');
  await p.waitForSelector('#main [data-chapter=ch1]');
  assert.deepEqual(errors,[]);
  assert.deepEqual(writes,[]);
  console.log(width,'turns OK');
  await p.close();
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
