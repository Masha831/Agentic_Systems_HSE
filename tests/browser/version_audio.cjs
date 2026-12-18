const assert = require('node:assert/strict');
const path = require('node:path');
const isolated = require('./isolated.cjs');

async function check(browser,root,tmp,width) {
  const p=await browser.newPage({viewport:{width,height:780}});
  p.setDefaultTimeout(5000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.request().url().startsWith(root+'/')?r.continue():r.abort());
  const written='Вечером бабушка позвала нас в сад.';
  const spoken='Она сказала: «Посмотрите на <яблоню>».';
  await p.addInitScript(text=>{
    const fetchOriginal=window.fetch;
    let n=Number(sessionStorage.getItem('test-count'));
    window.fetch=async(...args)=>{
      if(!String(args[0]).endsWith('/transcribe'))return fetchOriginal(...args);
      sessionStorage.setItem('test-count',String(++n));
      if(n===2)throw Error('offline');
      const response=await fetchOriginal(...args);
      if(!response.ok)return response;
      return Response.json({...await response.json(),text});
    };
  },spoken);
  await p.goto(root+'/#/s/move/discover/ticket');
  const choose=async(person,episode)=>{
    await p.selectOption('#p-person',person);
    await p.selectOption('#p-episode',episode);
  };
  await choose('nina','src1');
  await p.fill('#p-author','Анна');
  await p.fill('#p-account',written);
  const upload=async()=>{
    await p.setInputFiles('#p-voice',path.join(tmp,'silent.wav'));
    await p.waitForSelector('#p-account:enabled');
  };
  await upload();
  assert.equal(await p.inputValue('#p-account'),written);
  let src=await p.getAttribute('#p-review audio','src');
  await p.selectOption('#p-episode','src2');
  assert.equal(await p.inputValue('#p-account'),'');
  await p.fill('#p-account','Отдельная запись');
  await choose('maria','src1');
  assert.equal(await p.inputValue('#p-author'),'');
  assert.equal(await p.locator('#p-review audio').count(),0);
  await choose('nina','src1');
  assert.equal(await p.inputValue('#p-account'),written);
  await p.reload();
  await choose('nina','src1');
  assert.equal(await p.inputValue('#p-author'),'Анна');
  assert.equal(await p.inputValue('#p-account'),written);
  assert.equal(await p.getAttribute('#p-review audio','src'),src);
  assert.equal(await p.locator('#p-attached .p-excerpt p').textContent(),spoken);
  await upload();
  assert.equal(await p.inputValue('#p-account'),written);
  assert.equal(await p.getAttribute('#p-review audio','src'),src);
  if (width===390) {
    const downloaded=p.waitForEvent('download');
    await p.getByText('Скачать новую запись').click();
    assert.equal((await downloaded).suggestedFilename(),'Помню-запись.wav');
    await p.getByText('Повторить загрузку').click();
    await p.waitForSelector('#p-account:enabled');
    const replacement=await p.getAttribute('#p-review audio','src');
    assert.notEqual(replacement,src);
    src=replacement;
  }
  if (width===320) {
    await p.fill('#p-account','а'.repeat(4999));
    await p.click('[data-d=append-transcript]');
    assert.equal((await p.inputValue('#p-account')).length,4999);
    await p.fill('#p-account',written);
  }
  await p.click('[data-d=append-transcript]');
  const combined=written+'\n\n'+spoken;
  assert.equal(await p.inputValue('#p-account'),combined);
  assert.equal(await p.locator('[data-d=append-transcript]').count(),0);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.evaluate(()=>{
    const send=window.fetch;
    window.fetch=async(...args)=>{
      const response=await send(...args);
      if(response.ok && response.url.endsWith('/discoveries')) {
        await response.json();
        throw Error('lost acknowledgement');
      }
      return response;
    };
  });
  const lost=p.waitForResponse(r=>r.url().endsWith('/discoveries')&&r.ok());
  await p.click('[data-d=version]');
  const first=await (await lost).json();
  await p.waitForSelector('[data-d=version]:enabled');
  await p.reload();
  await choose('nina','src1');
  assert.equal(await p.inputValue('#p-account'),combined);
  const saved=p.waitForResponse(r=>r.url().endsWith('/discoveries')&&r.ok());
  await p.click('[data-d=version]');
  const {id,entry}=await (await saved).json();
  assert.equal(id,first.id);
  await p.waitForFunction(()=>document.querySelector('#p-account')?.value==='');
  assert.equal(entry.text,combined);
  assert.equal(entry.audio,src);
  await p.reload();
  await choose('nina','src1');
  assert.equal(await p.inputValue('#p-account'),'');
  assert.equal(await p.locator('#p-review audio').count(),0);
  await p.selectOption('#p-episode','src2');
  assert.equal(await p.inputValue('#p-account'),'Отдельная запись');
  await upload();
  await p.click('[data-d=detach-version]');
  await p.reload();
  await choose('nina','src2');
  assert.equal(await p.inputValue('#p-account'),'Отдельная запись');
  assert.equal(await p.locator('#p-review audio').count(),0);
  assert.deepEqual(errors,[]);
  console.log(width,'OK');
  await p.close();
}
isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
