const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const PomnuTools = require('../frontend/assets/discovery-tools.js');

function gallery(failAt,people=[]) {
  const story={id:'s',chapters:[]};
  const S={discoveries:{},route:{sid:'s',view:'discover'}};
  const progress={isConnected:true,append(b){this.retry=b.click;}};
  const src='/media/'+'c'.repeat(32)+'.jpg';
  const calls={uploads:0,registrations:0,focus:0};
  const handlers={};
  const document={
    addEventListener(name,fn){handlers[name]=fn;},
    querySelector:sel=>sel==='#p-progress'?progress:{},
    querySelectorAll:sel=>sel==='.p-gallery'?[{focus(){calls.focus++;},scrollIntoView(){}}]:[],
    createElement:()=>({addEventListener(name,fn){this[name]=fn;}})
  };
  const API={
    async upload(file,options){
      assert.equal(options.galleryStory,'s');
      assert.equal(options.interviewStory,undefined);
      if(++calls.uploads===1 && failAt==='upload')throw Error('offline');
      return {src};
    },
    async discovery(sid,body){
      if(++calls.registrations===1 && failAt==='register')throw Error('offline');
      return {id:'id',entry:{...body,story:sid,present:null}};
    }
  };
  const window={addEventListener(){}};
  vm.runInNewContext(fs.readFileSync('frontend/assets/discoveries.js','utf8'),{document,window,PomnuTools,API,Memoir:require('../frontend/assets/memoir.js')});
  const page=window.createDiscoveries({S,D:{server:true},esc:String,toast(){},
    storySources:()=>[],storyPeople:()=>people,storyEvents:()=>[],rerender:()=>page.html(story,'photos')});
  page.html(story,'photos');
  return {calls,progress,S,handlers,render:()=>page.html(story,"photos"),async choose(size=150){
    handlers.change({target:{id:'p-upload',files:[{size}]}});
    await new Promise(resolve=>setImmediate(resolve));
  }};
}
for (const stage of ['upload','register']) {
  test('gallery recovers from network loss during '+stage,async()=>{
    const {choose,calls,progress,S}=gallery(stage);
    await choose();
    assert.equal(Object.keys(S.discoveries).length,0);
    await progress.retry();
    assert.equal(calls.uploads,stage==='upload'?2:1);
    assert.equal(calls.registrations,stage==='register'?2:1);
    assert.equal(calls.focus,1);
    assert.equal(S.discoveries.id.story,'s');
  });
}
test('gallery refuses empty and oversize photos before sending',async()=>{
  const {choose,calls}=gallery();
  await choose(0);await choose(10*1024*1024+1);
  assert.equal(calls.uploads,0);
});

test('unsaved tags follow the image and person IDs after album reordering',()=>{
  const {S,render,handlers}=gallery(null,[{id:'a',name:'Анна'},{id:'b',name:'Анна'}]);
  const photo=n=>({story:'s',kind:'photo',image:'assets/img/'+n+'.jpg',present:['a']});
  S.discoveries={one:photo(1),two:photo(2)};
  assert.match(render(),/Анна · 1.*Анна · 2/);
  const status={};
  const card={dataset:{index:'1'},querySelectorAll:()=>[],querySelector:()=>status};
  handlers.change({target:{type:'checkbox',closest:()=>card}});
  assert.equal(status.textContent,'Отметки не сохранены');
  S.discoveries={two:photo(2),one:photo(1)};
  const [,second,first]=render().split('class="p-card p-gallery"');
  assert.match(second,/Отметки не сохранены/);
  assert.doesNotMatch(second,/value="a" checked/);
  assert.match(first,/value="a" checked/);
  assert.doesNotMatch(first,/Отметки не сохранены/);
});
