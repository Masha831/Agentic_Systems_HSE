const assert = require('node:assert/strict');
const isolated = require('./isolated.cjs');

// From the cover to a specific relative, source and chapter using the demo archive.
async function check(browser,root,tmp,width) {
  const p=await browser.newPage({viewport:{width,height:width===320?640:830}});
  p.setDefaultTimeout(5000);
  const errors=[];
  p.on('pageerror',error=>errors.push(error.message));
  await p.route('**/*',r=>r.request().url().startsWith(root+'/')?r.continue():r.abort());
  await p.goto(root+'/#/');
  await p.click('.red-cover');
  await p.waitForSelector('.book-leaf');
  await p.click('.reader-menu > summary');
  await p.click('.reader-panel a[href="#/library"]');
  await p.click('.book-nav .family-link');
  await p.waitForSelector('.tree-info');
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(await p.locator('select').count(),0);
  assert.equal(await p.locator('.kin-map .kin-person').count(),5);
  // Small trees fit without panning. The larger demo below can still zoom.
  assert(await p.locator('.kin-scroll').evaluate(view=>view.scrollWidth<=view.clientWidth+1));
  assert.equal(await p.locator('path.kin-parent').count(),2);
  assert.equal(await p.locator('path.kin-partner').count(),1);
  assert(await p.locator('.kin-map path').evaluateAll(paths=>paths.every(path=>getComputedStyle(path).strokeDasharray==='none')));
  await p.locator('.kin-map [data-id="nina"]').focus();
  assert.equal(await p.locator('path.kin-parent.traced').count(),1);
  const highlighted=()=>p.locator('.kin-related').evaluateAll(nodes=>nodes.map(n=>n.dataset.id).sort());
  assert.deepEqual(await highlighted(),['anna','maria']);
  await p.locator('.kin-person[data-id="viktor"]').hover();
  assert.deepEqual(await highlighted(),['anna']);
  await p.mouse.move(0,0);
  assert.deepEqual(await highlighted(),['anna','maria']);
  await p.click('.kin-pages a[href="#/family/people"]');
  await p.waitForSelector('.kin-directory');
  assert.equal(await p.locator('.kin-person').count(),8);
  await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await p.mouse.move(0,0);
  if(process.env.POMNU_SHOTS) await p.screenshot({path:process.env.POMNU_SHOTS+'/family-'+width+'.png',fullPage:true});
  for (const [id,name] of [['mikhail-p','Михаил Петрович'],['mikhail-g','Михаил Громов'],['nina','Нина']]) {
    const target=p.locator('.grove button[data-id="'+id+'"]:visible').first();
    assert((await target.getAttribute('aria-label')).includes(name));
    await target.click();
    assert.equal(await p.innerText('#sheet .ent-head h3'),name);
    if(id!=='nina') await p.keyboard.press('Escape');
  }
  const link=p.locator('#sheet .link-row').filter({hasText:'Младшая сестра Анны'});
  await link.locator('[data-action=source]').click();
  assert((await p.innerText('#sheet .src-text')).includes('Мама, Нина и я'));
  await p.click('#sheet a[href="#/s/move/chapter/ch1"]');
  assert.equal(await p.innerText('#chTitle'),'Отъезд');
  await p.locator('.reference[data-src=src1]').first().click();
  assert((await p.innerText('#sheet .src-text')).includes('Мама, Нина и я'));
  await p.keyboard.press('Escape');
  await p.goto(root+'/#/family');
  await p.waitForSelector('.tree-info');
  assert.equal(await p.locator('.kin-person').count(),5);
  await p.click('.kin-example');
  await p.waitForSelector('[data-action=demo-person]');
  assert.equal(await p.locator('.kin-map .kin-person').count(),23);
  assert.equal(await p.locator('path.kin-parent').count(),15);
  assert.equal(await p.locator('path.kin-partner').count(),7);
  await p.evaluate(()=>document.fonts.ready);
  if(width<500) await p.click('#kin-fit');
  if(process.env.POMNU_SHOTS) await p.screenshot({path:process.env.POMNU_SHOTS+'/family-demo-'+width+'.png',fullPage:true});
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.querySelector('.kin-scroll').scrollWidth<=document.querySelector('.kin-scroll').clientWidth+1));
  if(width<500) await p.click('#kin-fit');
  await p.click('.kin-person[data-id=sample-11]');
  await p.click('#sheet [data-id=sample-19]');
  assert.equal(await p.innerText('#sheet .sample-bio h3'),'Кира Белова');
  await p.keyboard.press('Escape');
  await p.click('.tree-info a[href="#/family"]');
  await p.waitForSelector('.kin-person[data-action=person]');
  assert.equal(await p.locator('.kin-person').count(),5);
  assert.deepEqual(errors,[]);
  await p.close();
  console.log(width,'OK');
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
