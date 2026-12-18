const test = require('node:test');
const assert = require('node:assert/strict');
const mount = require('./helpers/mount_book.cjs');
const {photoError}=require('../frontend/assets/memoir.js');

const file={type:'image/jpeg',size:4096,name:'memory.jpg'};
const before={src:'/media/'+'a'.repeat(32)+'.jpg'};
const after={src:'/media/'+'b'.repeat(32)+'.jpg'};
function interview(upload){
  let saved={session:1,typedDraft:'Мы сидели на веранде.',mode:'typing',photo:before};
  async function draft(op,id,value){
    if(id!=='move')return null;
    if(op==='put') saved=structuredClone(value);
    return structuredClone(saved);
  }
  const open=()=>mount(null,null,{hash:'#/s/move/talk',interview:{session:1,question:{text:'Где вы были?'}},
    draft,api:{upload}});
  return {open,saved:()=>saved};
}

test('interview photo survives network failure and reload, retry only on explicit click',async()=>{
  let requests=0;
  const flow=interview(async (f,options)=>{
    assert.equal(options.interviewStory,'move');
    assert.equal(options.galleryStory,undefined);
    assert.equal(f.name,file.name);
    if(++requests===1)throw Error('offline');
    return after;
  });
  const first=await flow.open();
  await first.photo(file);
  assert.match(first.main.innerHTML,/Повторить загрузку/);
  assert.equal(flow.saved().photo.src,before.src);
  const second=await flow.open();
  assert.equal(requests,1);
  await second.click('photo-retry');
  assert.equal(requests,2);
  assert.equal(flow.saved().photo.src,after.src);
  assert.equal(flow.saved().pendingPhoto,null);
  assert.match(second.main.innerHTML,/Мы сидели на веранде/);
});

test('cancelling a replacement keeps the earlier photo and ignores late success',async()=>{
  let resolve;
  const flow=interview(()=>new Promise(r=>{resolve=r;}));
  const app=await flow.open();
  const upload=app.photo(file);
  await new Promise(r=>setImmediate(r));
  assert.match(app.main.innerHTML,/Отменить загрузку/);
  await app.click('photo-cancel');
  resolve(after);
  await upload;
  assert.equal(flow.saved().photo.src,before.src);
  assert.equal(flow.saved().pendingPhoto,null);
  assert.match(app.main.innerHTML,/Мы сидели на веранде/);
});

test('missing MIME is accepted for supported photo extensions only',()=>{
  assert.equal(photoError({...file,type:'',name:'IMG.JPG'}),'');
  assert.ok(photoError({...file,type:'',name:'IMG.HEIC'}));
  assert.ok(photoError({...file,size:0}));
  assert.ok(photoError({...file,size:10*1024*1024+1}));
});

test('a rejected file restores the earlier answer without retaining the invalid upload',async()=>{
  const flow=interview(async()=>{throw Object.assign(Error('Файл повреждён'),{status:400});});
  const app=await flow.open();
  await app.photo(file);
  assert.equal(flow.saved().photo.src,before.src);
  assert.equal(flow.saved().pendingPhoto,null);
  assert.match(app.main.innerHTML,/Мы сидели на веранде/);
  assert.doesNotMatch(app.main.innerHTML,/Повторить загрузку/);
});

test('photo request cancels stalled fetch and rejects a response without a saved file',async()=>{
  const vm=require('node:vm'),fs=require('node:fs');
  const window={};
  let expire,cleared=0,stalled=true;
  const fetch=async(url,{signal})=>{
    if(!stalled)return {ok:true,json:async()=>({})};
    return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))));
  };
  vm.runInNewContext(fs.readFileSync('frontend/assets/api.js','utf8'),{
    window, AbortController, fetch, FormData:class {append(){}},
    setTimeout(cb,ms){assert.equal(ms,60000);expire=cb;return 1;},
    clearTimeout(){cleared++;}
  });
  const upload=window.API.upload(file);
  expire();
  await assert.rejects(upload,/больше минуты/);
  stalled=false;
  await assert.rejects(window.API.upload(file),/не подтвердил/);
  assert.equal(cleared,2);
});
