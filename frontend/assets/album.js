/* Обложка, архив и дерево используют те же истории и карточки, что и интервью. */
'use strict';
window.createAlbum = function ({S, D, esc, icon, plural, initials, storyPeople, storySources,
    storyPlaces, getStory, typeOf, narratorLine, contNote, discover, reduceMotion}) {
  const title = (text, tag='h2') => `<${tag} class="album-title"${tag==='h1'?' tabindex="-1"':''}>${esc(text)}</${tag}>`;
  const brand = '<a class="brand" href="#/" aria-label="Помню — на главную">Помню</a>';
  const motionKey = 'pomnu-still';
  let paused = false;
  try { paused = localStorage.getItem(motionKey)==='yes'; } catch {}
  const root = document.documentElement;
  document.addEventListener('keydown',()=>root.classList.add('keyboard'),true);
  document.addEventListener('pointerdown',()=>root.classList.remove('keyboard'),true);

  function updateMotion() {
    const off = paused || reduceMotion.matches;
    document.documentElement.classList.toggle('still', off);
    for (const b of document.querySelectorAll('[data-album-motion]')) {
      b.hidden=reduceMotion.matches;
      b.setAttribute('aria-pressed',String(!off));
      b.title = off ? 'Включить анимацию' : 'Выключить анимацию';
      b.innerHTML = `${icon('i-star-pomnu')}<span>${b.title}</span>`;
    }
  }
  document.addEventListener('click',e=>{
    if (!e.target.closest('[data-album-motion]')) return;
    paused=!paused;
    try {localStorage.setItem(motionKey,paused?'yes':'no');} catch {}
    updateMotion();
  });
  reduceMotion.addEventListener('change',updateMotion);
  updateMotion();

  function links(r, drawer=false) {
    const s=getStory(r.sid) || discover.homeStory();
    const here=r.view==='archive' && r.sub==='tree' ? 'tree' : r.sid && r.view!=='discover' ? 'library' : r.view;
    const list=[['home','#/','Главная','i-home'],['library','#/library','Мой архив','i-book']];
    if(s) list.push(['tree',`#/s/${s.id}/archive/tree`,'Дерево памяти','i-leaf'],
      ['discover',`#/s/${s.id}/discover`,'Открытия','i-star-pomnu']);
    return list.map(([key,url,label,ic])=>`<a class="${drawer?'nav-item':'mast-link'}" href="${url}"${here===key?' aria-current="page"':''}>${drawer?icon(ic):''}${label}</a>`).join('');
  }
  function mast(r) {
    return `<div class="mast-inner">
      <button class="icon-btn small-menu" type="button" data-action="open-drawer" aria-label="Открыть меню">${icon('i-menu')}</button>
      ${brand}
      <nav aria-label="Основная навигация">${links(r)}</nav>
      <div class="mast-actions">
        <button class="profile-trigger" data-action="open-drawer" type="button" aria-haspopup="dialog" aria-label="${esc(D.user.fullName)} — меню историй">
          <span>${esc(D.user.initials)}</span>${icon('i-chevron-down','ico-sm')}
        </button>
      </div>
    </div>`;
  }

  function book(s, full=false) {
    const nc=s.chapters.length, n=storySources(s.id).filter(x=>!x.intro).length;
    const count=nc ? `${nc} ${plural(nc,'глава','главы','глав')}` :
      n ? `${n} ${plural(n,'ответ','ответа','ответов')}` : 'Начало истории';
    const palette = {
      travel:'M1 15 Q7 4 13 12T25 12T37 10 M3 23 Q9 15 14 20T28 18',
      family:'M6 25Q18 19 27 3 M15 18Q12 13 13 7 M20 14Q28 15 33 9 M12 21Q20 23 23 21 M7 24L28 4',
      love:'M5 12Q9 -1 18 16Q32 -1 34 9Q35 15 18 24L9 16',
      path:'M3 21Q12 23 17 13T35 4 M24 6L35 3L33 13'
    };
    const mark=`<svg class="pencil-mark" viewBox="0 0 40 30" aria-hidden="true"><path d="${palette[s.type]||palette.family}"/></svg>`;
    const people=full && storyPeople(s.id).length, places=full && storyPlaces(s.id).length;
    return `<article class="b-item t-${s.type}">
      <a class="binding" href="#/s/${s.id}/${nc?'chapter':'talk'}" aria-label="${esc(s.title)} · ${count}">
        <span class="b-kind">${mark}${esc(typeOf(s).label)}</span>
        <h3>${esc(s.title)}</h3>
        <span class="b-meta" title="${esc(narratorLine(s))}">${esc(s.narrator)} · ${count}</span>
      </a>
      <div class="b-caption">
        <a href="#/s/${s.id}/talk">${n||s.sessions.length?'Продолжить разговор':'Рассказать'}${icon('i-arrow-right','ico-sm')}</a>
      </div>
      ${full ? `<div class="b-extra"><a href="#/s/${s.id}/archive/people">Люди · ${people}</a>
          <a href="#/s/${s.id}/archive/places">Места · ${places}</a>
          <a href="#/s/${s.id}/chapter">Главы · ${nc}</a></div>`:''}
    </article>`;
  }
  const blank = (filter='all')=>`<button class="blank-book" type="button" data-action="create" ${filter==='all'?'':`data-type="${filter}"`}>
    ${icon('i-plus')}Новая история
  </button>`;

  // Две незамкнутые линии напоминают о звуке голоса. На узких экранах остаётся один росчерк.
  function hero() {
    const line = (side, d) => `<svg class="voice-line ${side}" viewBox="0 0 500 150" preserveAspectRatio="none" aria-hidden="true">
       <path d="${d}"/><path d="${d}" transform="translate(1 2) scale(.997 .98)" opacity=".36"/>
      </svg>`;
    return `<section class="jacket" aria-labelledby="albumName">
      <div class="hand-title">
        ${line('left','M-5 87 C72 93 97 41 158 66 S229 119 272 77 Q291 59 299 88 T321 74 Q335 9 346 80 T365 72 Q372 32 382 82 T401 81 Q410 54 421 75 T448 80 Q461 70 493 74')}
        <h1 id="albumName" tabindex="-1">Помню</h1>
        <svg class="accent" viewBox="0 0 368 36" aria-hidden="true">
          <path pathLength="1" d="M5 29 Q136 1 352 11 Q190 9 56 31 Q186 11 361 14 M88 30 Q159 20 215 19"/>
        </svg>
        <svg class="rays" viewBox="0 0 65 70" aria-hidden="true">
          <path d="M9 37L18 6M26 44Q37 29 50 21M36 59L60 55"/>
        </svg>
        ${line('right','M6 75 C55 77 55 92 73 78 Q85 59 95 79 T113 69 Q124 31 132 79 T149 81 Q167 4 178 79 T199 77 Q213 43 229 75 C278 144 317 34 382 63 S467 103 505 87')}
      </div>
      <p>У каждой семьи есть история,<br>которую стоит рассказать.</p>
      <div class="jacket-buttons">
        <button type="button" data-action="create" class="btn btn-primary">${icon('i-mic')}Начать рассказ</button>
        <a class="btn btn-ghost" href="#/library">Открыть архив${icon('i-arrow-right','ico-sm')}</a>
      </div>
    </section>`;
  }
  function home() {
    const recent=S.stories.slice(0,3);
    return `<div class="album-home">${hero()}
      <div class="album-wrap">
        <section aria-label="Мои истории">
          <div class="shelf-heading">${title('Мои истории')}${S.stories.length>3?`<a class="text-link" href="#/library">Все истории ${icon('i-arrow-right','ico-sm')}</a>`:blank()}</div>
          <div class="bookcase">${recent.map(s=>book(s)).join('')||'<p class="help">Здесь появится ваш первый рассказ.</p>'}</div>
        </section>
        ${discover.home()}
      </div>
    </div>`;
  }

  function library() {
    const types=[['all','Все'],...Object.entries(D.types).map(([key,t])=>[key,t.plural])];
    const filtered=k=>S.stories.filter(s=>k==='all'||s.type===k);
    const shown=filtered(S.filter), cont=shown.find(s=>s.continueNote);
    return `<div class="page library">
      ${title('Мой архив','h1')}
      <div class="lib-controls">
        <div class="od-cluster" role="group" aria-label="Фильтр по типу истории">
        ${types.map(([k,label])=>`<button class="chip" type="button" data-action="filter" data-type="${k}" aria-pressed="${S.filter===k}">${esc(label)}<span class="n">${filtered(k).length}</span></button>`).join('')}
        </div>
        <button class="btn btn-primary" type="button" data-action="create">${icon('i-plus')}Новая история</button>
      </div>
      <div class="bookcase">${shown.map(s=>book(s,true)).join('')||blank(S.filter)}</div>
      ${cont ? `<aside class="last-page"><div><h2>${esc(cont.title)}</h2><p>${esc(contNote(cont))}</p></div>
        <a class="btn btn-secondary" href="#/s/${cont.id}/talk">${icon('i-mic')}Продолжить разговор</a></aside>`:''}
    </div>`;
  }

  // A branch groups people for display only. Relationships come from their archive cards.
  function tree(s, people, page) {
    const seats=[[50,47],[28,35],[72,34],[48,15],[11,54],[89,53],[30,63],[70,63],[50,75]];
    const pages=Math.max(1,Math.ceil(people.length/seats.length));
    const index=Math.min(pages,Math.max(1,parseInt(page,10)||1));
    const sorted=people.slice().sort((a,b)=>Number(!!b.narrator)-Number(!!a.narrator));
    const shown=sorted.slice((index-1)*seats.length,index*seats.length);
    const total=storySources(s.id).filter(x=>!x.intro).length;
    function leafLabel(person) {
      const [first,second]=person.name.trim().split(/\s+/);
      return second && shown.some(p=>p!==person && p.name.trim().split(/\s+/)[0]===first)
        ? `${first} ${second[0]}.` : first;
    }
    const personBtn=p=>`type="button" data-action="person" data-id="${esc(p.id)}" aria-label="${esc(p.name)}"`;
    return `<section class="grove">
      <div class="tree-art" style="--size:${Math.min(1,.74+people.length*.025+total*.012)}">
        <svg class="tree-lines" aria-hidden="true" viewBox="0 0 680 425" preserveAspectRatio="none">
          <path d="M313 413 Q355 337 324 224 Q311 165 267 114M322 411 Q357 306 329 203 Q317 156 330 64M332 404 Q352 297 340 230 Q334 180 409 92 M344 403 Q328 252 457 172 Q487 158 499 125M345 386 Q363 270 559 247 L594 227M328 384 Q318 216 132 191 Q90 186 58 167 M321 396 Q322 310 198 266 Q120 232 70 230 M320 315 Q242 234 195 143 M311 287 Q260 251 195 259M401 290 Q493 273 505 214M450 260 Q515 247 555 174"/>
          <path opacity=".6" d="M311 410 Q349 330 322 226 Q308 164 267 114M343 385 Q361 271 559 245M321 397 Q318 313 196 265 M324 381 Q316 218 133 193 M346 402 Q327 251 457 174"/>
        </svg>
        ${shown.map((p,i)=>`<button ${personBtn(p)} class="leaf-tag" style="left:${seats[i][0]}%;top:${seats[i][1]}%;--n:${i}" title="${esc(p.name)}">
          <span>${esc(leafLabel(p))}</span><small>${esc(initials(p))}</small></button>`).join('')}
      </div>
      <div class="tree-info"><h2>Дерево памяти</h2>
        <p>${people.length?'Выберите имя, чтобы увидеть, где этот человек встречается в рассказе.':'Начните рассказ и назовите близких. Здесь появятся их имена.'}</p>
        <label class="p-field">История<select class="input" id="tree-story">${S.stories.map(st=>`<option value="${esc(st.id)}"${s.id===st.id?' selected':''}>${esc(st.title)}</option>`).join('')}</select></label>
        <div class="branch-names">${shown.map(p=>`<button ${personBtn(p)}>${icon('i-leaf','ico-sm')}<span>${esc(p.name)}</span>${icon('i-chevron-right','ico-sm')}</button>`).join('')}</div>
        ${pages>1?`<nav class="od-cluster" aria-label="Ветви дерева">${Array.from({length:pages},(_,i)=>`<a class="chip" href="#/s/${s.id}/archive/tree/${i+1}" ${i+1===index?'aria-current="page"':''}>${i+1}</a>`).join('')}</nav>`:''}
        <a class="btn btn-secondary" href="#/s/${s.id}/talk">${icon('i-mic')}Продолжить разговор</a>
      </div>
    </section>`;
  }
  document.addEventListener('change',e=>{
    if(e.target.id==='tree-story') location.hash=`#/s/${e.target.value}/archive/tree`;
  });

  function afterRender(prev,r) {
    document.body.dataset.view=r.view;
    updateMotion();
    if(!canAnimate()) return;
    if(r.view==='chapter' && prev.view==='chapter' && prev.sid===r.sid && r.sub!==prev.sub) {
      const chapters=getStory(r.sid).chapters;
      const position=id=>Math.max(0,chapters.indexOf(id));
      if(position(r.sub)===position(prev.sub)) return;
      const forward=position(r.sub)>position(prev.sub);
      document.querySelector('.chapter')?.classList.add(forward?'turn-next':'turn-back');
    }
  }
  function canAnimate() { return !root.matches('.still,.keyboard'); }
  return {home, library, mast, links, tree, afterRender, canAnimate};
};
