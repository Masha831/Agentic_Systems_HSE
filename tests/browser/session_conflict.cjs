const assert = require('node:assert/strict');
const isolated = require('./isolated.cjs');

async function check(browser, root, tmp, width) {
  const ctx=await browser.newContext({viewport:{width,height:760}});
  ctx.setDefaultTimeout(6000);
  await ctx.route('**/*',r=>r.request().url().startsWith(root+'/')?r.continue():r.abort());
  const a=await ctx.newPage(), b=await ctx.newPage();
  const click=(p,action)=>p.click('[data-action="'+action+'"]');
  await a.goto(root+'/#/');
  await a.click('[data-mode=text]');
  await a.fill('#typed','В детстве мы часто ездили в Тулу.');
  await click(a,'save-typed');
  await a.waitForSelector('[data-action=finish]:enabled');
  await b.goto(a.url());
  await click(b,'rec-type');
  const draft='У бабушки в саду росла сирень. '+width;
  await b.fill('#typed',draft);
  await click(a,'finish');
  await click(a,'assemble');
  await a.waitForSelector('#chTitle');
  const answer=async()=>{
    const sent=b.waitForResponse(r=>r.url().endsWith('/answers'));
    await click(b,'save-typed');
    return sent;
  };
  if (width===320) await b.reload();
  else assert.equal((await answer()).status(),409);
  await b.waitForSelector('#typed:not([readonly])');
  assert.equal(await b.inputValue('#typed'),draft);
  assert.match(await b.innerText('#recorder'),/новую главу/);
  await b.reload();
  await b.waitForSelector('#typed');
  assert.equal(await b.inputValue('#typed'),draft);
  const response=await answer();
  assert.equal(response.status(),200);
  const {source,story}=await response.json();
  assert.equal(source.session,story.interview.session);
  await b.waitForSelector('[data-action=finish]:enabled');
  assert.equal(await b.locator('.noted').count(),1);
  assert.equal(await b.innerText('.noted'),draft);
  await ctx.close();
  console.log(width,'OK');
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
