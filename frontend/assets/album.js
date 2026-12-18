/* Обложка, архив и дерево используют те же истории и карточки, что и интервью. */
'use strict';
window.createAlbum = function ({S, esc, icon, plural, initials, storyPeople, storySources,
    storyPlaces, getStory, narratorLine, discover, reduceMotion}) {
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

  function familyStory() {
    const mine=personalStories();
    return mine.find(st=>storyPeople(st.id).length) || mine[0] || discover.homeStory();
  }
  function links(r, drawer=false) {
    const s=getStory(r.sid) || discover.homeStory();
    const here=r.view==='archive' && r.sub==='tree' ? 'tree' : r.sid && r.view!=='discover' ? 'library' : r.view;
    const list=[['home','#/','Главная','i-home'],['library','#/library','Оглавление','i-book']];

    list.push(['tree','#/family','Семейное древо','i-tree']);
    if(s) list.push(['discover',`#/s/${s.id}/discover`,'Открытия','i-star-pomnu']);
    list.push(['guide','#/guide','Инструкция','i-info'],['welcome','#/welcome','О сервисе','i-home']);
    return list.map(([key,url,label,ic])=>`<a class="${drawer?'nav-item':'mast-link'}" href="${url}"${here===key?' aria-current="page"':''}>${drawer?icon(ic):''}${label}</a>`).join('');
  }
  function mast(r) {
    if (r.view==='guide') return PomnuGuide.nav(r.sub,icon);
    if (r.view==='welcome') return welcomeNav();
    const s = getStory(r.sid);
    const talk = r.view==='talk' && s;
    const nav = talk ? `<nav class="tallies" aria-label="В этой истории">
      ${[['people','Люди'],['places','Места']].map(([kind,label])=>`<button type="button" data-action="tally" data-kind="${kind}" aria-haspopup="dialog">${label} <b id="total-${kind}" aria-live="polite">${total(s,kind)}</b></button>`).join('')}
      <a href="#/s/${s.id}/chapter">Главы <b>${s.chapters.length}</b></a>
    </nav>` : `<nav class="book-nav" aria-label="Книга">${r.view==='library'?'':`<a class="contents-link" href="#/library">Оглавление</a>`}
      <a class="family-link" href="#/family" aria-label="Семейное древо"${r.sub==='tree'?' aria-current="page"':''}>${icon('i-tree')}<span>Семейное древо</span><span class="short-tree">Древо</span></a></nav>`;
    return `<div class="mast-inner">
      ${brand}${!talk && window.POMNU?.user?.family ? `<button class="current-book" data-action="account"><span>${esc(window.POMNU.user.family.active?window.POMNU.user.family.name:'Личная книга')}</span> ${icon('i-chevron-down')}</button>`:''}${nav}
      <button class="icon-btn book-menu" type="button" data-action="open-drawer" aria-label="Открыть меню" aria-haspopup="dialog">${icon('i-menu')}</button>
    </div>`;
  }

  function total(s,kind) {
    const saved = kind==='people' ? storyPeople(s.id).filter(p=>!p.narrator) : storyPlaces(s.id);
    return saved.length + (s.talk.cue?.[kind]?.length || 0);
  }
  function refreshTotals(s, before) {
    for (const kind of ['people','places']) {
      const el=document.getElementById('total-'+kind);
      if (!el || S.route.sid!==s.id) continue;
      const count=total(s,kind), old=before?.[kind] ?? Number(el.textContent);
      el.textContent=String(count);
      if (canAnimate() && count>old) el.classList.add('increased');
    }
  }
  document.addEventListener('animationend', e=>{
    if (e.animationName==='number-up') e.target.classList.remove('increased');
  });

  const {isPersonal,bookChapters}=Memoir;
  const personalStories = () => S.stories.filter(isPersonal);
  function bookName() {
    const personal=personalStories();
    const ids=new Set(personal.map(s=>s.id));
    const sources=Object.values(S.sources).filter(x=>ids.has(x.story) && !x.intro);
    return sources.length ? Memoir.title(personal,Object.values(S.chapters).filter(ch=>ids.has(ch.story)),sources)
      : Memoir.title(S.stories,Object.values(S.chapters),Object.values(S.sources));
  }
  function coverImage() {
    return Memoir.dailyPhoto(S.stories.flatMap(s=>PomnuTools.gallery(s,storySources(s.id),
      s.chapters.map(id=>S.chapters[id]),Object.values(S.discoveries).filter(x=>x.story===s.id && x.image)))
      .filter(photo=>photo.src.startsWith('/media/')));
  }
  const bookmarkKey=personal=>(window.POMNU?.user?.drafts||'')+(personal?'pomnu-reading-chapter':'pomnu-demo-chapter');
  function readingLink() {
    const readable=s=>s.chapters.some(id=>S.chapters[id]);
    const personal=personalStories().filter(readable);
    const stories=personal.length ? personal : S.stories.filter(readable);
    let last;
    try { last=localStorage.getItem(bookmarkKey(personal.length)); } catch {}
    const story=stories.find(s=>s.chapters.includes(last) && S.chapters[last]) || stories[0];
    if (!story) return {href:'#/library',resume:false};
    const id=story.chapters.find(id=>id===last && S.chapters[id]) || story.chapters.find(id=>S.chapters[id]);
    return {href:`#/s/${story.id}/chapter/${id}`,resume:last===id};
  }
  function welcomeNav() {
    return `<div class="mast-inner welcome-nav">
      <a href="#/welcome" class="brand" data-action="welcome-jump" aria-controls="welcome-top">Помню</a>
      <nav aria-label="Знакомство с Помню">
        <a class="word-btn" href="#/guide">Инструкция</a>
        ${window.POMNU?.server && !window.POMNU.user?.login?'<button type="button" class="word-btn" data-action="account">Войти</button>':''}
        <button type="button" class="word-btn" data-action="welcome-jump" aria-controls="welcome-discover">Открытия</button>
        <a class="btn btn-secondary" href="#/">Моя книга ${icon('i-arrow-right')}</a>
      </nav>
    </div>`;
  }

  // Use only the fictional book and the original binding on the introductory page.
  function welcome() {
    const start=`<a class="btn btn-primary welcome-start" href="#/"><span>Начать <span class="welcome-wide">свою </span>книгу</span> ${icon('i-arrow-right')}</a>`;
    const questions=[
      ['Как этот день запомнили другие?', 'В «Втором билете» можно записать воспоминание другого человека о том же дне. Обе версии сохранятся отдельно.'],
      ['Чем занималась мама в моём возрасте?', 'В разделе «Мама в мои 20» укажите свой возраст и год рождения мамы. Рядом с её воспоминаниями тех лет можно записать свои.'],
      ['Почему в рассказах разные даты?', '«Семейный детектив» поможет сравнить записи, найти расхождения и придумать уточняющий вопрос для родных.'],
      ['Кто всегда оставался за кадром?', 'Отметьте близких на фотографиях. «Человек за кадром» покажет, о ком в семье рассказывают, но кто редко попадает на снимки.'],
      ['А что случилось дальше?', 'В «Семейном кино» можно угадать продолжение истории, а потом узнать развязку со слов рассказчика и послушать его запись, если она есть.']
    ];
    return `<div class="welcome" id="welcome-top">
      <section class="welcome-hero" aria-labelledby="welcome-title">
        <div class="welcome-copy">
          <h1 id="welcome-title" tabindex="-1">История семьи<br>вашим <span>голосом<svg viewBox="0 0 275 15" preserveAspectRatio="none" aria-hidden="true">
            <path d="M2 11Q110 -2 271 6Q162 2 54 10M23 12Q125 4 227 7" />
          </svg></span></h1>
          <p>Говорите или пишите о том, что вам дорого. «Помню» задаст вопросы и соберёт из ваших рассказов книгу с фотографиями и голосами близких.</p>
          <div class="welcome-actions">
            ${start}
            <a class="word-btn" href="#/welcome/sample/1">${icon('i-book')} <span><span class="welcome-wide">Полистать </span>пример</span></a>
          </div>
        </div>
        <div class="welcome-book">
          <a class="red-cover" href="#/welcome/sample/1" aria-label="Открыть пример книги «Поездка в Томск»">
            <img class="red-binding" width="1065" height="1477" src="assets/img/book-red.png" alt="" fetchpriority="high">
            <span class="cover-title long">Поездка в Томск</span>
            <span class="cover-open cover-ornament">${icon('ink-mark')}</span>
          </a>
        </div>
      </section>
      <section class="welcome-how" aria-labelledby="welcome-how">
        <h2 id="welcome-how" tabindex="-1">Как это работает</h2>
        <ol>
          <li>${icon('ink-home')}
            <h3>Начните с воспоминания</h3>
            <p>Каким был дом, где вы выросли? Расскажите вслух, напишите пару строк или выберите старое фото.</p>
          </li>
          <li>${icon('ink-conversation')}
            <h3>Вспомните детали</h3>
            <p>«А кто жил по соседству?» На экране появится вопрос. Ответьте на него или продолжайте рассказ.</p>
          </li>
          <li>${icon('ink-pages')}
            <h3>Соберите главу</h3>
            <p>Нажмите «Собрать главу». Вы сможете поправить текст и послушать записи, из которых он сложился.</p>
          </li>
        </ol>
        <a class="word-btn welcome-manual" href="#/guide">${icon('i-book')} Инструкция в картинках ${icon('i-arrow-right')}</a>
      </section>
      <section class="welcome-discover" aria-labelledby="welcome-discover">
        <div>
          <h2 id="welcome-discover" tabindex="-1">Семейные открытия</h2>
          <p>Из рассказов складывается семейное древо. В меню «Открытия» вас ждут ещё пять способов узнать близких лучше.</p>
          <a href="#/family/demo" class="word-btn">${icon('i-tree')} Посмотреть пример древа ${icon('i-arrow-right')}</a>
        </div>
        <div class="welcome-questions">
          ${questions.map(([q,a])=>`<details><summary>${q}${icon('i-plus')}</summary><p>${a}</p></details>`).join('')}
        </div>
      </section>
      <footer class="welcome-end">
        ${icon('ink-mark')}
        <h2>А что помните вы?</h2>
        ${start}
      </footer>
    </div>`;
  }

  function home() {
    const name=bookName(), src=coverImage(), {href,resume}=readingLink();
    return `<section class="book-desk" aria-label="Семейная книга">
      <h1 tabindex="-1" class="book-object">
        <a href="${esc(href)}" class="red-cover" aria-label="${resume?'Читать дальше':'Открыть книгу'} «${esc(name)}»">
          <img class="red-binding" width="1065" height="1477" src="assets/img/book-red.png" alt="" fetchpriority="high">
          <span class="cover-title${name.length>19?' long':''}">${esc(name)}</span>
          ${src?`<img class="daily-image" src="${esc(src)}" alt="Фото дня из архива">`:''}
          <span class="cover-open">${resume?'Читать дальше':'Открыть'} ${icon('i-arrow-right')}</span>
        </a>
      </h1>
      <div class="desk-actions" role="group" aria-label="Добавить воспоминание">
        ${[['voice','i-mic','Рассказать'],['text','i-edit','Написать'],['photo','i-image','Добавить фото']].map(([mode,ic,label])=>`<button type="button" data-action="start-story" data-mode="${mode}"><span>${icon(ic)}</span>${mode==='voice'?icon('ink-home','desk-home'):''}${label}</button>`).join('')}
        <p class="help" role="status" id="start-status"></p>
      </div>
    </section>`;
  }

  function searchRow(hit) {
    const {kind,id,sid,label,story,snippet}=hit;
    const type={chapter:'Глава',person:'Человек',place:'Место',source:'Запись',story:'История'}[kind];
    const info=[snippet,kind!=='story' && story && !label.includes(story) && !snippet.includes(story) && story].filter(Boolean);
    const content=`<small>${type}</small><span>${esc(label)}<small>${esc(info.join(' · '))}</small></span>${icon('i-chevron-right')}`;
    if (kind==='chapter' || kind==='story') {
      const chapter=kind==='chapter'?id:getStory(sid).chapters[0];
      const href=`#/s/${sid}/${chapter?'chapter/'+chapter:'talk'}`;
      return `<a class="book-result" href="${esc(href)}">${content}</a>`;
    }
    return `<button class="book-result" type="button" data-action="${kind}" data-${kind==='source'?'src':'id'}="${esc(id)}" aria-haspopup="dialog">${content}</button>`;
  }
  document.addEventListener('input', e=>{
    if (e.target.id!=='book-search') return;
    const query=e.target.value.trim();
    const list=document.querySelector('.index-list');
    const results=document.querySelector('.index-results');
    list.hidden=!!query;
    results.hidden=!query;
    if (!query) { results.innerHTML=''; return; }
    const hits=Memoir.search(S,query);
    const message=hits.length ? `${hits.length} ${plural(hits.length,'результат','результата','результатов')}`
      : 'Ничего не найдено. Попробуйте часть имени, место или год.';
    results.innerHTML=`<p class="help" role="status">${message}</p>${hits.map(searchRow).join('')}`;
  });


  function chapterList(chapters,label) {
    if (!chapters.length) return '';
    return `<ol class="index-chapters" aria-label="${label}">
      ${chapters.map(({s,id,ch},i)=>`<li class="index-story">
        <a class="index-entry" href="#/s/${esc(s.id)}/chapter/${esc(id)}">
          <span class="visually-hidden">Глава ${i+1}. </span>
          <span class="index-numeral" aria-hidden="true"></span>
          <span class="index-name">${esc(ch.title)}</span>
          <span class="index-leader" aria-hidden="true"></span>
          <span class="visually-hidden">Страница </span>
          <span class="index-folio" data-folio="${esc(id)}"></span>
        </a>
      </li>`).join('')}
    </ol>`;
  }
  function draftStatus(s) {
    const count=storySources(s.id).filter(x=>!x.intro && x.session===s.talk.session).length;
    const pending=count || s.talk.pendingPhoto || s.talk.photo || s.talk.typedDraft || s.talk.blob || s.talk.pendingAnswer || (!s.quick && !s.chapters.length);
    if (!pending && s.talk.rec!=='assembling') return '';
    return s.talk.rec==='assembling'?'Собираем главу…':
      count?`${count} ${plural(count,'запись','записи','записей')}`:'Продолжить';
  }
  function draftLink(s) {
    const status=draftStatus(s);
    if (!status) return '';
    return `<a class="pending-line" href="#/s/${esc(s.id)}/talk"><span>${esc(s.title)}${window.POMNU?.user?.family?.active?`<small class="draft-author">${esc(s.narrator)}</small>`:''}</span><small>${status}</small></a>`;
  }
  function storyLinks(s) {
    const path=`#/s/${esc(s.id)}`;
    return `<section class="index-materials">
      <h2>${esc(s.title)}</h2>
      <p class="help">${esc(narratorLine(s))}</p>
      <nav aria-label="Разделы истории ${esc(s.title)}">
        <a href="${path}/talk">${draftStatus(s)?'Продолжить рассказ':'Новая глава'}</a>
        <a href="${path}/archive/people">Люди</a>
        <a href="${path}/archive/places">Места</a>
        <a href="${path}/archive/timeline">События</a>
        <a href="${path}/discover">Открытия</a>
      </nav>
    </section>`;
  }
  function indexContent() {
    const chapters=bookChapters(S,true);
    const stories=personalStories().filter(s=>!s.quick || s.chapters.length || draftStatus(s));
    const drafts=stories.map(draftLink).filter(Boolean);
    const examples=S.stories.filter(s=>!isPersonal(s));
    return `${chapterList(chapters,'Главы книги')}
      ${chapters.length?`<div class="index-end" aria-hidden="true">${icon('ink-mark')}</div>`:
        '<p class="index-empty">Здесь появится первая глава вашей книги.</p>'}
      <div class="index-extras">
        ${drafts.length?`<details data-section="drafts" ${chapters.length?'':'open'}>
          <summary>Черновики <span>${drafts.length}</span>${icon('i-chevron-down')}</summary>
          ${drafts.join('')}
        </details>`:''}
        ${stories.length?`<details data-section="materials">
          <summary>Материалы историй ${icon('i-chevron-down')}</summary>
          ${stories.map(storyLinks).join('')}
        </details>`:''}
        <details data-section="examples" ${stories.length?'':'open'}>
          <summary>Примеры ${icon('i-chevron-down')}</summary>
          ${chapterList(bookChapters(S,false),'Главы из примеров')}
          ${examples.map(draftLink).join('')}
          <a class="word-btn sample-link" href="#/sample/1">Поездка в Томск · 4 вымышленные главы ${icon('i-arrow-right')}</a>
          ${examples.length?`<details data-section="example-materials">
            <summary>Материалы примеров ${icon('i-chevron-down')}</summary>
            ${examples.map(storyLinks).join('')}
          </details>`:''}
        </details>
      </div>`;
  }
  function refreshStory() {
    const list=document.querySelector('.index-list');
    if (!list) return;
    const open=new Set(Array.from(list.querySelectorAll('details[open]'),el=>el.dataset.section));
    list.innerHTML=indexContent();
    list.querySelectorAll('details').forEach(el=>{ el.open=open.has(el.dataset.section); });
    document.querySelector('.book-index .folio-label').textContent=bookName();
    const query=document.querySelector('#book-search');
    if (query?.value) query.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function library() {
    return `<div class="page library">
      <header class="book-index">
        <p class="folio-label">${esc(bookName())}</p>
        ${title('Оглавление','h1')}
      </header>
      <div class="index-list">${indexContent()}</div>
      <div class="index-tools">
        <label class="index-search">${icon('i-search')}<input id="book-search" type="search" maxlength="120" autocomplete="off" aria-label="Поиск по книге" placeholder="Поиск по книге"></label>
        <button class="word-btn" type="button" data-action="create" aria-label="Новая история">${icon('i-plus')}<span>Новая история</span></button>
      </div>
      <div class="index-results" hidden></div>
    </div>`;
  }


  // Sample records are local to the tree and never enter the interview archive.
  const sample=[
    ['Лев Орлов','1924–2008','Построил дом у реки. На косяке кухни отмечал рост каждого внука.'],
    ['Вера Орлова','1927–2016','Собирала семейные письма в синей шляпной коробке.'],
    ['Павел Орлов','1948','Научил детей ходить под парусом на самодельной лодке.'],
    ['Зоя Орлова','1950','Пекла на воскресные обеды пироги с черёмухой.'],
    ['Нина Белова','1952','Снимала на плёнку все летние встречи у реки.'],
    ['Илья Белов','1951','Вместе с Ниной устроил в кладовой фотолабораторию.'],
    ['Борис Орлов','1958','Каждый год сажал у дома новую яблоню.'],
    ['Анна Орлова','1960','Учила внуков различать птиц по голосам.'],
    ['Денис Орлов','1973','Отреставрировал отцовскую лодку и назвал её «Зоя».'],
    ['Инна Орлова','1975','Рисует акварельные карты семейных путешествий.'],
    ['Олег Орлов','1978','Помнит все песни, которые пела бабушка Вера.'],
    ['Елена Белова','1977','Оцифровала мамины негативы и начала собирать эту книгу.'],
    ['Марк Белов','1976','Нашёл проект старого дома в городском архиве.'],
    ['Софья Белова','1982','Записала на кассету рассказ деда о первой зиме в доме.'],
    ['Роман Орлов','1984','Привёз из поездки саженец груши для отцовского сада.'],
    ['Юлия Орлова','1986','Собрала тетрадь рецептов нескольких поколений.'],
    ['Лидия Орлова','1990','Каждое лето устраивает в саду домашний театр.'],
    ['Матвей Орлов','2000','Первым в семье прошёл на лодке всю реку.'],
    ['Ася Орлова','2004','Зарисовала каждый дом на старой улице.'],
    ['Кира Белова','2003','Узнала на старом снимке свою школу.'],
    ['Лука Белов','2007','Собрал макет дома по чертежам отца.'],
    ['Фёдор Орлов','2011','Придумал имена всем яблоням в саду.'],
    ['Майя Орлова','2015','Играет ласточку в спектаклях тёти Лиды.']
  ].map(([name,years,note],i)=>({id:'sample-'+i,story:'sample',name,years,note,links:[],narrator:i===11}));
  for(const [a,b,...kids] of [[0,1,2,4,6],[2,3,8,10],[4,5,11,13],[6,7,14,16],[8,9,17,18],[11,12,19,20],[14,15,21,22]]) {
    sample[a].links.push({to:sample[b].id,label:'Супруг'});
    for(const k of kids) for(const parent of [a,b])
      sample[parent].links.push({to:sample[k].id,label:'Родитель'});
  }
  function demoPerson(id) {
    const p=sample.find(m=>m.id===id);
    if(!p) return '';
    const row=m=>`<button class="word-btn" data-action="demo-person" data-id="${m.id}">${esc(m.name)} →</button>`;
    const incoming=label=>sample.filter(m=>m.links.some(l=>l.label===label && l.to===id));
    const outgoing=label=>sample.filter(m=>p.links.some(l=>l.label===label && l.to===m.id));
    return `<article class="sample-bio"><h3>${esc(p.name)}</h3><small>${p.years}</small><p>${esc(p.note)}</p>
      ${[['Родители',incoming('Родитель')],['Брак',[...incoming('Супруг'),...outgoing('Супруг')]],['Дети',outgoing('Родитель')]]
        .map(([label,list])=>list.length?`<section><small>${label}</small>${list.map(row).join('')}</section>`:'').join('')}</article>`;
  }
  function tree(s, page='tree') {
    const stories=s?S.stories.filter(st=>isPersonal(st)===isPersonal(s)):[];
    const demo=page==='demo', directory=page==='people';
    const people=demo?sample:stories.flatMap(st=>storyPeople(st.id));
    const {families}=Memoir.familyGraph(people);
    const names=Memoir.treeNames(people,initials);
    function person(p,style='') {
      const {name,hint,aria}=names.get(p.id);
      const role=(p.narrator && /^рассказчица$/iu.test(p.role)?p.role:hint).split(',')[0].replace(/ рассказчи(?:ка|цы)$/iu,'');
      const displayName=role && name.toLowerCase().startsWith(role.toLowerCase()+' ') ? name.slice(role.length+1) : name;
      const caption=directory && p.name==='Я' ? stories.find(st=>st.id===p.story)?.title : role;
      return `<button type="button" class="kin-person" style="${style}" data-action="${demo?'demo-person':'person'}" data-id="${esc(p.id)}" aria-label="${esc(aria)}">
        <span class="kin-initials${p.narrator?' narrator':''}">${esc(initials(p))}</span>
        <span class="kin-name">${esc(displayName)}</span><small>${demo?p.years:esc(caption || role)}</small>
      </button>`;
    }
    function branch(family) {
      const {width,height,pos,lines,bases,sprigs,small}=Memoir.familyLayout(family);
      const ink=(shape,x,y,sx=1,sy=Math.abs(sx),angle=0)=>
        `<use href="#ink-${shape}" transform="translate(${x} ${y}) scale(${sx} ${sy}) rotate(${angle})"/>`;
      const roots=bases.map(({x,y,pair,siblings,joint,left,right})=>{
        const foot=height-93, scale=bases.length===1?1:.58;
        const top=joint ?? y+(siblings?78:pair?8:71);
        const trunk=joint
          ? `M${x-8} ${foot} C${x-3} ${foot-18} ${x-6} ${top-19} ${left.x} ${left.y}
             Q${x-5} ${top-28} ${x} ${top-16} Q${x+4} ${top-26} ${right.x} ${right.y}
             C${x+2} ${top-13} ${x+12} ${foot-23} ${x+8} ${foot}`
          : `M${x-8*scale} ${foot} C${x-4} ${foot-12} ${x-10} ${top+12} ${x} ${top} Q${x+6} ${top+13} ${x+8*scale} ${foot}`;
        return `<path class="kin-trunk" d="${trunk}"/>`+ink('roots',x,foot,scale,1);
      }).join('');
      const paths=lines.map(({type,d,members})=>`<path class="kin-${type}" d="${d}" data-members="${esc(JSON.stringify(members))}"/>`).join('');
      const buds=sprigs.map(({x,y,side,scale,angle,shape='shoot'})=>{
        const size=Math.min(scale,(side>0?width-x:x)/(shape==='perch'?150:57));
        return ink(shape,x,y,side*size,size,angle);
      }).join('');
      const crown=family.rows.at(-1).map((p,i,row)=>{
        const {x,y}=pos.get(p.id), side=x<width/2?-1:1;
        const outer=i===0 || i===row.length-1;
        const room=(side>0?width-x:x)-16;
        const k=Math.min(small?1:.75,room/127);
        if(!outer) return ink('shoot',x+side*13,y-15,side*.85,.85,i%2?-8:-23);
        return ink('crown',x+side*16,y-12,side*k,Math.min(.94,(y-18)/69),i%2?-3:2);
      }).join('');
      const connections=family.links.map(({from,to})=>[from,to]);
      const nodes=family.rows.flat().map(p=>{
        const {x,y}=pos.get(p.id);
        return person(p,`left:${x}px;top:${y-26}px`);
      });
      return `<section class="kin-branch">
        <div class="kin-scroll" tabindex="0" data-connections="${esc(JSON.stringify(connections))}" aria-label="Родственные связи. Старшие у корней, младшие выше.">
          <div class="kin-map${small && width<=640?' sapling':''}" style="width:${width}px;height:${height}px">
            <svg viewBox="0 0 ${width} ${height}" aria-hidden="true">${roots}${paths}${buds}${crown}</svg>
            ${nodes.join('')}
          </div>
        </div>
      </section>`;
    }
    const list=directory && `<div class="kin-directory">${people.map(p=>person(p)).join('')}</div>`;
    return `<section class="grove">
      <header class="tree-info">
        <h1 tabindex="-1">${demo?'Семья Орловых':directory?'Все люди':'Семейное древо'}</h1>
        ${demo?`<small>Вымышленная семья · 4 поколения · ${people.length} человека</small>
          <a class="word-btn" href="#/family">← Моё древо</a>`:
          people.length?`<nav class="kin-pages" aria-label="Семья">
            <a href="#/family" ${directory?'':'aria-current="page"'}>${icon('i-tree')}Древо</a>
            <a href="#/family/people" ${directory?'aria-current="page"':''}>${icon('i-users')}Все люди <span>${people.length}</span></a>
          </nav>`:''}
      </header>
      ${directory && people.length?list:families.length?`
        <button type="button" id="kin-fit" hidden>Показать целиком</button>
        ${families.map(branch).join('')}`:`
        <div class="kin-empty">
          <svg class="seed" viewBox="-80 -102 160 120" aria-hidden="true">
            <path d="M-61 4Q-17 0 60 3M-28 8L-12 8M6 9L29 8M2 2Q-9-14 0-42"/>
            <use href="#ink-sprig" transform="translate(0 -42) rotate(-7)"/>
            <use href="#ink-sprig" transform="translate(-3 -20) scale(-.85 .85)"/>
          </svg>
          <p>${people.length?'Пока неизвестно, кто кому приходится.':'Расскажите, кто входит в вашу семью.'}</p>
          <small>Например, «Мою маму зовут Анна».</small>
          ${s?`<a class="btn btn-primary" href="#/s/${esc(s.id)}/talk">${icon('i-mic')}Рассказать о семье</a>`:
            `<button class="btn btn-primary" data-action="start-story" data-mode="voice">${icon('i-mic')}Рассказать о семье</button>`}
        </div>`}
      ${!demo && !directory?'<a class="word-btn kin-example" href="#/family/demo">Посмотреть пример →</a>':''}
    </section>`;
  }
  // Capture the actual cover before the router replaces the home page.
  function captureCover() {
    const cover=document.querySelector('.book-desk .red-cover, .welcome-book .red-cover');
    if (!cover || !canAnimate() || !cover.animate) return;
    const rect=cover.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom<=0 || rect.top>=innerHeight) return;
    const front=cover.cloneNode(true);
    const surroundings=Array.from(document.querySelectorAll('.mast-inner,.desk-actions,.welcome-copy'),el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      const copy=el.cloneNode(true);
      Object.assign(copy.style,{position:'absolute',left:x+'px',top:y+'px',width:width+'px',height:height+'px'});
      return copy;
    });
    return {rect,front,surroundings};
  }

  let endOpening;
  function openCover(snapshot) {
    endOpening?.();
    if (!snapshot || !canAnimate()) return;
    const spread=document.querySelector('.page.reader .book-spread');
    if (!spread) return;
    const {rect,front,surroundings}=snapshot;
    const single=matchMedia('(max-width:820px)').matches;
    const bounds=spread.getBoundingClientRect();
    const width=document.documentElement.clientWidth, height=single?innerHeight:bounds.height;
    const top=single?0:bounds.top;
    const spine=single?0:width/2, pageWidth=single?width:bounds.width/2;
    const stage=document.createElement('div');
    stage.className='opening-stage';
    stage.inert=true;
    stage.setAttribute('aria-hidden','true');
    stage.innerHTML='<div class="opening-home"></div><div class="opening-volume reader"><div class="opening-board"><div class="opening-front"></div><div class="opening-back"></div></div><div class="opening-paper"></div></div>';
    const volume=stage.querySelector('.opening-volume'), board=stage.querySelector('.opening-board');
    const paper=stage.querySelector('.opening-paper'), face=stage.querySelector('.opening-front');
    const back=stage.querySelector('.opening-back'), home=stage.querySelector('.opening-home');
    home.append(...surroundings);
    volume.style.cssText=`top:${top}px;left:${spine}px;width:${pageWidth}px;height:${height}px;perspective:${pageWidth*3.6}px`;
    front.style.cssText=`width:${rect.width}px;transform-origin:0 0;transform:scale(${pageWidth/rect.width},${height/rect.height})`;
    face.style.width=rect.width+'px';
    face.append(front);
    // Both sides are live typeset pages, so the handoff matches the chapter exactly.
    if(single) {
      const inner=document.createElement('div');
      inner.className='chapter-inner';
      inner.append(spread.cloneNode(true));
      paper.append(inner);
    } else {
      back.append(spread.children[0].cloneNode(true));
      paper.append(spread.children[1].cloneNode(true));
    }
    stage.querySelectorAll('[id],[data-action],[href]:not(use)').forEach(el=>{
      el.removeAttribute('id');
      el.removeAttribute('data-action');
      el.removeAttribute('href');
    });
    stage.querySelectorAll('img').forEach(el=>el.loading='eager');
    document.body.append(stage);
    const duration=single?720:920;
    const motion=(el,frames,ms=duration,easing='cubic-bezier(.33,0,.22,1)')=>
      el.animate(frames,{duration:ms,easing,fill:'both'});
    function finish() {
      stage.remove();
      if(endOpening===finish) endOpening=null;
      for(const type of ['resize','keydown','pointerdown','wheel']) window.removeEventListener(type,finish,true);
      reduceMotion.removeEventListener('change',finish);
    }
    endOpening=finish;
    for(const type of ['resize','keydown','pointerdown','wheel']) window.addEventListener(type,finish,true);
    reduceMotion.addEventListener('change',finish);
    const sx=rect.width/pageWidth, sy=rect.height/height;
    motion(home,[{opacity:1},{opacity:0}],duration*.28);
    motion(volume,[
      {transform:`translate(${rect.left-spine}px,${rect.top-top}px) scale(${sx},${sy})`},
      {transform:`translate(${(rect.left-spine)*.14}px,${(rect.top-top)*.8}px) scale(${sx*.94},${sy*.94})`,offset:.48},
      {transform:'translate(0,0) scale(1)'}
    ]);
    motion(board,[{transform:'rotateY(0deg)'},{transform:'rotateY(-180deg)'}],duration,'cubic-bezier(.48,.04,.24,1)');
    motion(paper,[
      {opacity:0,transform:'translate(2%,1%) scale(.955,.925)'},
      {opacity:1,transform:'translate(2%,1%) scale(.955,.925)',offset:.18},
      {opacity:1,transform:'translate(0,0) scale(1)',offset:.68},
      {opacity:1,transform:'translate(0,0) scale(1)'}
    ],duration,'linear');
    const shade=document.createElement('div');
    shade.className='opening-shade';
    paper.append(shade);
    motion(shade,[{opacity:.64},{opacity:.24,offset:.42},{opacity:0,offset:.85},{opacity:0}],duration,'linear');
    const exit=motion(stage,[{opacity:1},{opacity:1,offset:.89},{opacity:0}],duration,'linear');
    exit.finished.then(finish,finish);
  }

  let treeObserver;
  function sizeTree() {
    treeObserver?.disconnect();
    const fit=document.getElementById('kin-fit');
    if(!fit) return;
    const views=[...document.querySelectorAll('.kin-scroll')];
    const reserve=document.querySelector('.kin-example') ? 300 : 250;
    for(const view of views) {
      const strokes=[...view.querySelectorAll('[data-members]')].map(path=>({path,ids:JSON.parse(path.dataset.members)}));
      const people=view.querySelectorAll('.kin-person');
      const connections=JSON.parse(view.dataset.connections);
      let hovered,focused;
      function trace(event) {
        const node=event.target.closest('.kin-person');
        if(!node || node.contains(event.relatedTarget)) return;
        if(event.type==='pointerover') hovered=node;
        if(event.type==='pointerout') hovered=null;
        if(event.type==='focusin') focused=node;
        if(event.type==='focusout') focused=null;
        const active=hovered || focused;
        // A shared stem is not evidence of a direct relationship.
        const id=active?.dataset.id;
        const related=new Set(connections.filter(pair=>pair.includes(id)).flat());
        for(const {path,ids} of strokes) path.classList.toggle('traced',ids.includes(id));
        for(const person of people)
          person.classList.toggle('kin-related',person!==active && related.has(person.dataset.id));
      }
      for(const type of ['pointerover','pointerout','focusin','focusout']) view.addEventListener(type,trace);
    }
    let overview=false;
    function resize() {
      let wide=false;
      for(const view of views) {
        const map=view.firstElementChild;
        const maxZoom=views.length===1 && map.offsetWidth<550 && innerWidth>=900 ? 1.12 : 1;
        const pageFit=innerWidth>=900 && views.length===1
          ? Math.max(.82,(innerHeight-reserve)/parseFloat(map.style.height)):1;
        const scale=Math.min(pageFit,view.clientWidth/parseFloat(map.style.width));
        const floor=map.classList.contains('sapling') ? .42 : .82;
        wide ||= scale<floor;
        const zoom=Math.min(maxZoom,Math.max(overview?0:floor,scale));
        map.style.zoom=zoom;
        map.style.setProperty('--kin-zoom',zoom);
        const overflow=view.scrollWidth-view.clientWidth;
        view.tabIndex=overflow>1?0:-1;
        view.scrollLeft=overflow/2;
      }
      fit.hidden=!wide;
      fit.textContent=overview?'Увеличить':'Показать целиком';
    }
    fit.onclick=()=>{ overview=!overview; resize(); };
    resize();
    // Zoom changes the observed height. Defer writes until WebKit has
    // finished notifying both the tree and the document for this frame.
    const grove=document.querySelector('.grove');
    let frame;
    treeObserver=new ResizeObserver(()=>{
      if(frame) return;
      frame=requestAnimationFrame(()=>{
        frame=null;
        if(grove.isConnected) resize();
      });
    });
    treeObserver.observe(grove);
    treeObserver.observe(document.documentElement);
  }
  function afterRender(prev,r) {
    sizeTree();
    document.body.dataset.view=r.view;
    if (r.view==='chapter') {
      const ids=getStory(r.sid)?.chapters || [];
      const id=ids.includes(r.sub)?r.sub:ids[0];
      if (id && S.chapters[id]) {
        try { localStorage.setItem(bookmarkKey(isPersonal(getStory(r.sid))),id); } catch {}
      }
    }
    updateMotion();
    const photo = document.querySelector('.daily-image');
    if (photo) photo.onerror = () => photo.remove();
  }
  function canAnimate() { return !root.matches('.still,.keyboard'); }
  return {home, welcome, library, refreshStory, mast, links, familyStory, tree, demoPerson, sizeTree, captureCover, openCover, afterRender, canAnimate, total, refreshTotals};
};
