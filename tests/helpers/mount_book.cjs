const vm = require('node:vm');
const fs = require('node:fs');
const Memoir = require('../../frontend/assets/memoir.js');

// Run the app router and edit handlers against a minimal DOM and the synthetic seed.
module.exports=async function mount(storage,title,options={}){
  const events={}, main={}, location={hash:options.hash||'#/s/move/chapter/ch1'};
  const seed=structuredClone(require('../../backend/app/seed.json'));
  if(options.server) seed.server=true;
  if(options.interview) seed.stories[0].interview=options.interview;
  if(title) seed.chapters.ch1.title=title;
  const addEventListener=(key,fn)=>{events[key]=fn;};
  const node={appendChild(){},hidden:true,focus(){},scrollIntoView(){},classList:{add(){}}};
  const document={createElement:()=>({}),addEventListener,querySelectorAll:()=>[],querySelector:q=>q==='#main'?main:q.startsWith('.reader')?null:node};
  const window={POMNU:seed,matchMedia:()=>({matches:true}),sessionStorage:storage,addEventListener,scrollTo(){},
    createDiscoveries:()=>({leave(){}}),
    createAccount:()=>({menu:()=>"",afterBoot(){}}),
    createAlbum:()=>({links:()=>'',library:()=>'',mast:()=>'',afterRender(){},canAnimate:()=>false})};
  vm.runInNewContext(fs.readFileSync('frontend/assets/app.js','utf8'),{
    window,document,location,AbortController,setTimeout:()=>{},clearTimeout,clearInterval,Memoir:{...Memoir,chapterDrafts:()=>Memoir.chapterDrafts(()=>storage)},
    PomnuVoice:{draft:options.draft|| (async()=>null)},API:options.api,
    URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},
    Image:class {set src(value){this.naturalWidth=48;this.naturalHeight=32;this.onload();}}
  });
  await new Promise(resolve=>setImmediate(resolve));
  const click=(action,i)=>{
    const target={isConnected:true,parentElement:{querySelector:()=>({})},dataset:{action,i,ch:'ch1'},closest:q=>q==='[data-action]'?target:null};
    return events.click({target});
  };
  const type=(i,value)=>{
    node.value=value;
    events.input({target:{id:'ed',value,
      parentElement:{querySelector:()=>({dataset:{ch:'ch1',i}})}}});
  };
  const navigate=hash=>{location.hash=hash;events.hashchange();};
  const photo=file=>events.change({target:{id:'photoInput',files:[file]}});
  return {click,type,navigate,main,photo};
};
