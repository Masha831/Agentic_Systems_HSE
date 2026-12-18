/* Leaf through adjacent chapters. Only commit a navigation when the gesture ends. */
'use strict';
// Momentum can continue after the router has mounted the next chapter.
let lastChapterWheel=-Infinity;
window.bindChapterTurns = function(inner,{preview,layout,go,icon,canAnimate}) {
  const lifecycle=new AbortController();
  const {signal}=lifecycle;
  const links=new Map();
  for(const dir of [-1,1]){
    const rel=dir>0?'next':'prev';
    const link=inner.querySelector('.chapter-next a[rel='+rel+']');
    if(!link) continue;
    links.set(dir,link);
    const edge=document.createElement('a');
    edge.className='chapter-edge '+rel;
    edge.href=link.hash;
    edge.setAttribute('aria-label',(dir>0?'Следующая глава. ':'Предыдущая глава. ')+link.querySelector('.next-label').textContent);
    edge.setAttribute('aria-keyshortcuts',dir>0?'ArrowRight':'ArrowLeft');
    edge.draggable=false;
    edge.innerHTML=icon(dir>0?'i-chevron-right':'i-chevron-left');
    inner.append(edge);
  }
  const blocked=()=>document.querySelector('dialog[open], .reader-menu[open], #popover:not([hidden]), .opening-stage');
  const interactive='a:not(.chapter-edge),button,summary,input,textarea,select,audio,video,[contenteditable]';
  const single=matchMedia('(max-width:820px)');
  let gesture,turn,frame,swallowed=false;

  // Inert, full-width copies preserve the exact line breaks on both faces of the sheet.
  function paper(dir) {
    const stage=document.createElement('div');
    stage.className='turn-stage';
    stage.inert=true;
    stage.setAttribute('aria-hidden','true');
    const here=inner.closest('.page.reader').cloneNode(true);
    const next=preview(links.get(dir).hash);
    for(const page of [here,next]) {
      page.classList.remove('is-entering');
      page.querySelectorAll('.reader-controls,.chapter-edge,.chapter-recovery').forEach(el=>el.remove());
      page.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
      page.querySelectorAll('[data-action]').forEach(el=>el.removeAttribute('data-action'));
      page.querySelectorAll('img').forEach(el=>el.loading='eager');
    }
    here.style.marginTop=-scrollY+'px';
    document.body.append(stage);
    function face(page,side) {
      const layer=document.createElement('div');
      layer.className='turn-face '+side;
      layer.append(page);
      stage.append(layer);
      return layer;
    }
    const forward=dir>0;
    const flat=single.matches;
    const under=face(next,flat?'':forward?'right':'left');
    layout(next.querySelector('.chapter-inner'))();
    const front=flat ? (forward?face(here,'single'):under) : face(here,forward?'right':'left');
    const back=flat ? null : face(next.cloneNode(true),forward?'left':'right');
    if(flat) front.classList.add('single');
    const shade=document.createElement('div');
    shade.className='turn-shade';
    front.append(shade);
    const shadeBack=back && shade.cloneNode(false);
    if(back) back.append(shadeBack);
    const perspective=Math.max(900,innerWidth*1.8);
    return {
      stage,
      paint(t) {
        const angle=flat ? -90*(forward?t:1-t) : -180*dir*t;
        front.style.transform=`perspective(${perspective}px) rotateY(${angle}deg)`;
        if(back) back.style.transform=`perspective(${perspective}px) rotateY(${angle+180*dir}deg)`;
        shade.style.opacity=String(Math.sin(t*Math.PI));
        if(back) shadeBack.style.opacity=shade.style.opacity;
      }
    };
  }

  function cancel() {
    cancelAnimationFrame(frame);
    turn?.paper?.stage.remove();
    turn=gesture=null;
  }
  function begin(dir) {
    if(!links.has(dir) || blocked() || turn) return false;
    turn={dir,progress:0,paper:canAnimate()?paper(dir):null};
    turn.paper?.paint(0);
    return true;
  }
  function settle(commit) {
    const {dir,paper,progress}=turn;
    const end=commit?1:0;
    const duration=(commit?280:175)*Math.abs(end-progress);
    const start=performance.now();
    function step(now) {
      const t=paper && canAnimate() && duration ? Math.min(1,Math.max(0,(now-start)/duration)):1;
      // Smooth deceleration, without overshooting the spine.
      paper?.paint(progress+(end-progress)*t*(2-t));
      if(t<1) frame=requestAnimationFrame(step);
      else if(commit) go(links.get(dir).hash);
      else cancel();
    }
    step(start);
  }

  inner.addEventListener('pointerdown',e=>{
    swallowed=false;
    if(!e.isPrimary){ if(gesture) cancel(); return; }
    if(turn || blocked() || e.button!==0 || e.target.closest(interactive)) return;
    // Mouse drag in prose must still select text.
    if(e.pointerType==='mouse' && !e.target.closest('.chapter-edge') && e.target.closest('.blk,.photo,.pull,.book-title')) return;
    gesture={x:e.clientX,y:e.clientY,id:e.pointerId,start:e.timeStamp};
  },{signal});
  inner.addEventListener('pointermove',e=>{
    if(!gesture || e.pointerId!==gesture.id) return;
    const dx=gesture.x-e.clientX, dy=gesture.y-e.clientY;
    if(!turn){
      if(Math.max(Math.abs(dx),Math.abs(dy))<9) return;
      if(Math.abs(dx)<Math.abs(dy)*1.35 || !begin(Math.sign(dx))) {gesture=null;return;}
      inner.setPointerCapture(e.pointerId);
      swallowed=true;
    }
    turn.progress=Math.min(1,Math.max(0,dx*turn.dir/(innerWidth*.72)));
    turn.paper?.paint(turn.progress);
  },{signal});
  inner.addEventListener('pointerup',e=>{
    if(!gesture || gesture.id!==e.pointerId)return;
    const {x,start}=gesture;
    gesture=null;
    if(!turn)return;
    const distance=(x-e.clientX)*turn.dir;
    settle(distance>=Math.min(96,innerWidth*.2) || (distance>32 && distance/(e.timeStamp-start)>.5));
  },{signal});
  for(const type of ['pointercancel','lostpointercapture']) inner.addEventListener(type,e=>{
    // Touch transfers implicit capture from a paragraph to the reader.
    if(gesture?.id===e.pointerId && (type==='pointercancel' || e.target===inner))cancel();
  },{signal});

  inner.addEventListener('click',e=>{
    if(swallowed && e.detail){swallowed=false;e.preventDefault();e.stopPropagation();return;}
    if(e.button || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey || blocked())return;
    const link=e.target.closest('.chapter-edge, .chapter-next a[rel]');
    if(!link)return;
    const dir=link.hash===links.get(1)?.hash?1:-1;
    e.preventDefault();
    if(turn)return;
    if(!e.detail || !canAnimate())go(link.hash);
    else if(begin(dir))settle(true);
  },{capture:true,signal});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && turn){cancel();return;}
    const dir=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
    if(!links.has(dir) || e.defaultPrevented || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey ||
       blocked() || e.target.closest('input,textarea,select,[contenteditable],audio,video') || !getSelection().isCollapsed)return;
    e.preventDefault();
    if(e.repeat || turn)return;
    go(links.get(dir).hash);
  },{signal});
  let wheelDistance=0, lastWheel=0;
  inner.addEventListener('wheel',e=>{
    if(e.ctrlKey || e.metaKey || blocked() || Math.abs(e.deltaX)<=1.5*Math.abs(e.deltaY))return;
    const now=performance.now(), dir=Math.sign(e.deltaX);
    if(now-lastChapterWheel<180){
      lastChapterWheel=now;
      e.preventDefault();
      return;
    }
    if(!links.has(dir))return;
    e.preventDefault();
    if(gesture || turn)return;
    if(now-lastWheel>160 || Math.sign(wheelDistance)!==dir)wheelDistance=0;
    lastWheel=now;
    wheelDistance+=e.deltaX*(e.deltaMode===1?16:e.deltaMode===2?innerWidth:1);
    if(Math.abs(wheelDistance)>=70 && begin(dir)){
      lastChapterWheel=now;
      wheelDistance=0;
      settle(true);
    }
  },{passive:false,signal});
  window.addEventListener('resize',cancel,{signal});
  window.addEventListener('blur',cancel,{signal});
  return ()=>{cancel();lifecycle.abort();inner.querySelectorAll('.chapter-edge').forEach(el=>el.remove());};
};
