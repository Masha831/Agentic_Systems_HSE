const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const isolated = require('./isolated.cjs');

async function check(browser, root, tmp, width) {
  const page = await browser.newPage({viewport:{width,height:width===320?640:850}});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/*', r=>r.request().url().startsWith(root+'/')?r.continue():r.abort());
  const dialog = page.locator('.edition');
  const image = dialog.locator('img');
  const btn = name => dialog.getByRole('button',{name,exact:true});
  const shot = async name => {
    if (process.env.PRINT_EVIDENCE) await page.screenshot({path:path.join(process.env.PRINT_EVIDENCE,`${name}-${width}.png`)});
  };
  async function open() {
    await page.locator('.reader-menu > summary').click();
    await page.locator('[data-action=print-book]').click();
    await image.waitFor();
    await image.evaluate(el=>el.decode());
    await page.evaluate(()=>document.fonts.ready);
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  async function pdf(link) {
    const [file] = await Promise.all([page.waitForEvent('download'),link.click()]);
    const data = await fs.readFile(await file.path());
    assert.equal(data.subarray(0,5).toString(), '%PDF-');
    return data;
  }
  try {
    await page.goto(root+'/#/s/move/chapter/ch1');
    await open();
    await shot('cover');
    const start = await image.getAttribute('src');
    await dialog.getByLabel('Вишнёвая').check();
    await image.waitFor();
    assert.notEqual(await image.getAttribute('src'), start);
    await btn('Увеличить тираж').click();
    assert.equal(await dialog.getByLabel('Тираж',{exact:true}).inputValue(),'2');
    await btn('Следующая страница').click();
    await image.evaluate(el=>el.decode());
    assert.equal(await image.getAttribute('alt'),'Страница 1');
    await shot('page');
    await btn('Предыдущая страница').click();
    await shot('order');
    await btn('Сохранить заявку').click();
    await dialog.getByText('Заявка сохранена').waitFor();
    assert.match(await dialog.locator('.edition-result').innerText(), /Вишнёвая · 2 экз/);
    await shot('saved');
    const first = await pdf(dialog.locator('.edition-result a'));
    if (process.env.PRINT_EVIDENCE && width===1280) await fs.writeFile(path.join(process.env.PRINT_EVIDENCE,'Pomnu.pdf'),first);
    await page.reload();
    await open();
    await dialog.locator('summary').click();
    assert.deepEqual(await pdf(dialog.locator('article a')), first);
    await btn('Закрыть').click();
    await dialog.waitFor({state:'detached'});
    assert.deepEqual(errors,[]);
    console.log(`OK: print reservation and PDF after reload at ${width}px`);
  } finally { await page.close(); }
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
