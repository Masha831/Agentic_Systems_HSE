const assert=require('node:assert/strict');
const isolated=require('./isolated.cjs');

async function check(browser,root,tmp,width) {
  const page=await browser.newPage({viewport:{width,height:800}});
  page.setDefaultTimeout(6000);
  let release;
  const waitForPhotos=new Promise(resolve=>{ release=resolve; });
  await page.route('**/*',async route=>{
    const req=route.request();
    if (!req.url().startsWith(root+'/')) return route.abort();
    if (req.resourceType()==='image') await waitForPhotos;
    return route.continue();
  });
  try {
    await page.goto(root+'/#/s/move/chapter/ch1',{waitUntil:'domcontentloaded'});
    const photos=page.locator('#main .print-mount img');
    await photos.first().waitFor({state:'attached'});
    await photos.evaluateAll(images=>images.forEach(img=>img.loading='eager'));
    await page.evaluate(()=>document.fonts.ready);
    const sizes=()=>photos.evaluateAll(images=>images.map(img=>[img.offsetWidth,img.offsetHeight]));
    const reserved=await sizes();
    assert(reserved.length>=2 && reserved.every(([w,h])=>w>0 && h>0));
    release();
    await photos.evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
    assert.deepEqual(await sizes(),reserved,'Photos must not shift the text after loading');
    const style=await page.locator('#main .book-leaf .read').first().evaluate(el=>{
      const css=getComputedStyle(el);
      return [parseFloat(css.fontSize),parseFloat(css.lineHeight),css.hyphens];
    });
    assert(style[0]>=(width<=820?18:17) && style[1]>=style[0]*1.55 && style[2]!=='auto');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log(width,'reading OK');
  } finally {
    release();
    await page.close();
  }
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
