const test = require('node:test');
const assert = require('node:assert/strict');
const Memoir = require('../frontend/assets/memoir.js');

function session(){
  const entries=new Map();
  return {getItem:k=>entries.get(k),setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k)};
}

test('late save does not clear a newer edit and different chapters are isolated',()=>{
  const storage=session(), drafts=Memoir.chapterDrafts(()=>storage);
  drafts.remember('c1','0','А','Б');
  const pending=drafts.read('c1');
  drafts.remember('c1','0','А','В');
  drafts.remember('c2','title','Дом','Наш дом');
  drafts.clear('c1',pending);
  assert.equal(drafts.read('c1').value,'В');
  drafts.remember('c1','0','А','А');
  assert.equal(drafts.read('c1'),null);
  assert.equal(drafts.read('c2').value,'Наш дом');
});

test('blocked session storage still keeps drafts in memory until navigation away from the site',()=>{
  const drafts=Memoir.chapterDrafts(()=>{throw Error('disabled');});
  assert.equal(drafts.remember('c','title','Было',''),false);
  assert.equal(drafts.read('c').value,'');
  assert.equal(drafts.volatile(),true);
  drafts.clear('c');
  assert.equal(drafts.volatile(),false);
});

const mount=require('./helpers/mount_book.cjs');

test('unsaved paragraph survives the library round trip, escaped, until explicit cancellation',async()=>{
  const storage=session();
  const app=await mount(storage);
  await app.click('edit-blk','0');
  app.type('0','<Наш дом>');
  app.navigate('#/library');
  app.navigate('#/s/move/chapter/ch1');
  assert.match(app.main.innerHTML,/Продолжить правку/);
  await app.click('edit-blk','0');
  assert.match(app.main.innerHTML,/&lt;Наш дом&gt;<\/textarea>/);
  await app.click('cancel-blk','0');
  assert.equal(Memoir.chapterDrafts(()=>storage).read('ch1'),null);
});

test('reload after another editor changed the title shows both versions without overwriting',async()=>{
  const storage=session(), app=await mount(storage);
  await app.click('edit-blk','title');
  app.type('title','Мой заголовок');
  const reloaded=await mount(storage,'Их заголовок');
  assert.match(reloaded.main.innerHTML,/Сравнить версии/);
  assert.match(reloaded.main.innerHTML,/Их заголовок/);
  assert.match(reloaded.main.innerHTML,/Мой заголовок/);
  await reloaded.click('discard-edit','title');
  assert.doesNotMatch(reloaded.main.innerHTML,/Мой заголовок/);
});

for (const scenario of ['conflict','offline','identical']) {
  test('chapter title after 409: '+scenario,async()=>{
    const storage=session();
    let writes=0;
    const app=await mount(storage,'Дом',{server:true,api:{
      health:async()=>({mock:true}),
      editTitle:async()=>{writes++;throw Object.assign(Error('conflict'),{status:409});},
      state:async()=>{
        if(scenario==='offline')throw Error('offline');
        return {chapters:{ch1:{story:'move',title:scenario==='identical'?'Наш дом':'Их дом'}}};
      }
    }});
    await app.click('edit-blk','title');
    app.type('title','Наш дом');
    await app.click('save-blk','title');
    assert.equal(writes,1);
    const draft=Memoir.chapterDrafts(()=>storage).read('ch1');
    if(scenario==='identical'){
      assert.equal(draft,null);
      assert.match(app.main.innerHTML,/Наш дом/);
      return;
    }
    assert.equal(draft.value,'Наш дом');
    if(scenario==='offline')assert.match(app.main.innerHTML,/id="ed"/);
    else {
      assert.match(app.main.innerHTML,/<details open><summary>Сравнить версии/);
      assert.match(app.main.innerHTML,/Их дом/);
      assert.match(app.main.innerHTML,/Наш дом/);
    }
  });
}
