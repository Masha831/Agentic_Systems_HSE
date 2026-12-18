const assert = require('node:assert/strict');
const isolated = require('./isolated.cjs');

async function check(browser,root,tmp,width) {
  const ctx=await browser.newContext({viewport:{width,height:760}});
  ctx.setDefaultTimeout(5000);
  await ctx.route('**/*',r=>r.request().url().startsWith(root+'/')?r.continue():r.abort());
  const first=await ctx.newPage();
  const second=await ctx.newPage();
  const url=root+'/#/s/move/talk';
  const a='Летом я жил на даче.';
  const b='По выходным к нам приезжала тётя.';
  for(const p of [first,second]) {
    await p.goto(url);
    await p.click('[data-action=rec-type]');
  }
  async function write(p,text) {
    await p.fill('#typed',text);
    await p.waitForFunction(async value=>(await window.PomnuVoice.draft('get','move'))?.typedDraft===value,text);
  }
  await write(first,a);
  await write(second,b);
  await first.reload();
  assert.equal(await first.inputValue('#typed'),a);
  await first.click('[data-action=save-typed]');
  await first.waitForSelector('#typed',{state:'detached'});
  await second.reload();
  assert.equal(await second.inputValue('#typed'),b);
  await second.close();
  await first.close();
  const reopened=await ctx.newPage();
  await reopened.goto(url);
  assert.equal(await reopened.inputValue('#typed'),b);
  await reopened.click('[data-action=save-typed]');
  await reopened.waitForSelector('#typed',{state:'detached'});
  await reopened.reload();
  await reopened.waitForSelector('[data-action=rec-type]');
  assert.equal(await reopened.locator('#typed').count(),0);
  // Старый формат: один строковый ключ на историю, без номера черновика.
  await reopened.evaluate(async text=>{
    const snapshot=await (await fetch('/api/state')).json();
    const session=snapshot.stories.find(s=>s.id==='move').interview.session;
    await new Promise((resolve,reject)=>{
      const open=indexedDB.open('pomnu-voice-drafts'+(globalThis.POMNU?.user?.drafts||''),1);
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const tx=open.result.transaction('drafts','readwrite');
        tx.objectStore('drafts').put({session,mode:'typing',typedDraft:text},'move');
        tx.oncomplete=()=>{open.result.close();resolve();};
        tx.onabort=()=>reject(tx.error);
      };
    });
  },a);
  await reopened.reload();
  assert.equal(await reopened.inputValue('#typed'),a);
  const third=await ctx.newPage();
  await third.goto(url);
  await third.waitForSelector('[data-action=rec-type]');
  await third.click('[data-action=rec-type]');
  await write(third,b);
  await reopened.reload();
  assert.equal(await reopened.inputValue('#typed'),a);
  await third.reload();
  assert.equal(await third.inputValue('#typed'),b);
  await ctx.close();
  console.log(width,'OK');
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
