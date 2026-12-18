/* «Открытия» и личный помощник используют только выбранную историю. */
'use strict';
window.createDiscoveries = function ({S, D, esc, icon, toast, getStory, storySources, storyPeople,
    storyEvents, mergeStory, rerender, openSheet, sourceHTML, speak, stopSpeak, stopVoice}) {

  const T = PomnuTools;
  const $ = sel => document.querySelector(sel);
  const pages = {
    ticket:['Второй билет','Чью сторону истории мы ещё не слышали?'],
    age:['Мама в мои 20','Сравните два поколения в одном возрасте'],
    detective:['Семейный детектив','Проверьте даты и разные версии'],
    photos:['Человек за кадром','Посмотрите, кого нет на снимках'],
    cinema:['Семейное кино','Сделайте выбор и услышьте, как всё было']
  };
  const article = (title, body) => `<article class="p-card"><h3>${esc(title)}</h3>${body}</article>`;
  const btn = (action, label, primary=false, extra='') => `<button type="button" class="btn btn-${primary?'primary':'secondary'} btn-sm btn-wrap" data-d="${action}" ${extra}>${esc(label)}</button>`;
  const anchor = (sid, page, label, primary=false) => `<a class="btn btn-${primary?'primary':'secondary'} btn-sm btn-wrap" href="#/s/${encodeURIComponent(sid)}/${Object.hasOwn(pages,page)?'discover/':''}${page}">${esc(label)}</a>`;
  const options = (items, selected) => items.map(([k,v])=>`<option value="${esc(k)}"${selected===k?' selected':''}>${esc(v)}</option>`).join('');
  const select = (id, title, items, key) => `<label class="p-field">${esc(title)}<select class="input" id="${id}">${options(items,key)}</select></label>`;
  const shorten = (s, n=75) => s.length>n ? s.slice(0,n)+'…' : s;
  const sourceName = x => `${x.session}.${x.n} · ${shorten(x.text,58)}`;
  const audio = url => /^\/media\/[a-f0-9]{32}\.(wav|ogg|mp3|webm|m4a|mp4)$/i.test(url||'') ?
    `<audio class="p-audio" controls preload="metadata" src="${esc(url)}"></audio>` : '';
  const cite = x => `<button type="button" class="link-btn" data-d="cite" data-id="${esc(x.id)}">${esc(x.kind==='version'?x.author:'Сессия '+x.session+' · Ответ '+x.n)} ↗</button>`;
  const excerpt = x => x ? `<div class="p-excerpt"><p>${esc(x.text)}</p>${cite(x)}${audio(x.audio)}</div>` : '';
  const field = (name, title, hint, value='') => `<label class="p-field">${esc(title)}<textarea class="input" id="${name}" rows="3" maxlength="5000" placeholder="${esc(hint)}">${esc(value)}</textarea></label>`;
  const safeImage = url => /^(assets\/img\/[\w.-]+|\/media\/[a-f0-9]{32}\.(jpg|png|webp))$/i.test(url||'');
  let active='', mode='', pick={}, state, recording=null;
  const entryList = sid => Object.entries(S.discoveries).filter(([,v])=>v.story===sid).map(([id,v])=>({...v,id}));
  function readStory(s) {
    const sources = storySources(s.id).filter(x=>!x.intro && x.text?.trim());
    const people = storyPeople(s.id), events = storyEvents(s.id), entries = entryList(s.id);
    const cast = T.participants(people,sources,events,entries,s.narratorId);
    return {s,sources,people,events,entries,cast};
  }
  function homeStory() {
    const hasAnswers = st => storySources(st.id).some(x=>!x.intro && x.text?.trim());
    return S.stories.find(st=>st.chapters.length && hasAnswers(st)) ||
      S.stories.find(hasAnswers) || S.stories[0];
  }
  function home() {
    const s = homeStory();
    if (!s) return '';
    return `<section class="p-home">
      <h2 class="album-title">Открытия</h2>
      <p class="help">По истории «${esc(s.title)}»</p>
      <div class="p-hub">${Object.entries(pages).map(([k,[name,desc]],i)=>`<a href="#/s/${s.id}/discover/${k}"><small aria-hidden="true">0${i+1}</small><strong>${name}</strong><span>${desc}</span></a>`).join('')}</div>
    </section>`;
  }
  function html(s, sub, chapter) {
    const next = Object.hasOwn(pages,sub) ? sub : 'ticket';
    if (active!==s.id) { active=s.id; pick={}; }
    mode=next;
    state=readStory(s);
    if (s.chapters.includes(chapter)) state.chapter=S.chapters[chapter];
    const tabs = Object.entries(pages).map(([k,[name]])=>`<a href="#/s/${s.id}/discover/${k}" ${mode===k?'aria-current="page"':''}>${name}</a>`).join('');
    const body = !state.sources.length && !['photos','detective'].includes(mode) ?
      article('Вспомните один эпизод',`<p>После знакомства сохраните хотя бы один ответ. Он станет основой для открытий.</p>${anchor(s.id,'talk','Начать разговор',true)}`) :
      ({ticket,age,detective,photos,cinema})[mode]();
    return `<div id="discover"><nav aria-label="Открытия" class="p-tabs">${tabs}</nav>
      ${!D.server?'<p class="p-warning">Открыта статическая копия. Для записи, помощника и сохранения нужен сервер приложения.</p>':''}
      <section id="p-body" tabindex="-1">${body}</section></div>`;
  }
  function draw() {
    if (S.route.sid===active && S.route.view==='discover') rerender();
  }
  function leave(prev,next) {
    if (prev.sid!==next.sid || prev.view!==next.view || prev.sub!==next.sub || prev.chapter!==next.chapter) {
      stopSpeak();
      cancelMic();
      if (prev.sid!==next.sid) {active='';pick={};}
      if (prev.view==='discover') {delete pick.end;}
    }
  }
  async function save(entry) {
    if (!D.server) throw Error('Для сохранения запустите сервер приложения');
    const sid=active, current=pick;
    const pending=entry.kind==='photo' && current.tags?.get(entry.image);
    const version=entry.kind==='version' && state.version;
    const result=await API.discovery(sid,entry);
    if (version && result.entry && versionsByKey.get(version.key)===version) {
      writeVersion({key:version.key});
    }
    if (pending && current.tags.get(entry.image)===pending) current.tags.delete(entry.image);
    if (result.entry) S.discoveries[result.id]=result.entry;
    if (result.person) {
      const updated = await API.state();
      Object.assign(S.people, updated.people);
      Object.assign(S.sources, updated.sources);
      if (sid===active) pick.person=result.person;
    }
    if (sid===active && (!version || state.version===version) && (entry.kind!=='photo' || mode==='photos')) {
      draw();
    }
    toast('Сохранено в истории');
  }
  // Один черновик на участника в конкретном эпизоде. Объект заменяется при каждой правке.
  const versionsByKey=new Map();
  function readVersion(story,person,source) {
    const key='pomnu:version:v1:'+(globalThis.POMNU?.user?.drafts||'')+JSON.stringify([story,person,source]);
    if (!versionsByKey.has(key)) {
      let draft;
      try {draft=JSON.parse(window.sessionStorage.getItem(key));} catch {}
      const str=k=>typeof draft?.[k]==='string'?draft[k]:'';
      versionsByKey.set(key,{key,author:str('author'),text:str('text'),
        requestId:/^[a-f0-9]{32}$/.test(str('requestId'))?draft.requestId:undefined,
        audio:audio(str('audio'))?str('audio'):'',preview:str('preview')});
    }
    return versionsByKey.get(key);
  }
  function writeVersion(draft) {
    const {key,author,text,audio,preview,requestId}=draft;
    versionsByKey.set(key,draft);
    try {
      if (author || text || audio || preview) window.sessionStorage.setItem(key,JSON.stringify({author,text,audio,preview,requestId}));
      else window.sessionStorage.removeItem(key);
    } catch {
      if (!draftStorageWarning) toast('Черновики версий доступны только до перезагрузки страницы.');
      draftStorageWarning=true;
    }
  }
  let draftStorageWarning=false;
  function rememberVersion(changes={}) {
    if (!state?.version || !$('#p-account')) return;
    const before=state.version;
    state.version={...before,author:$('#p-author').value,text:$('#p-account').value,...changes};
    if (before.author?.trim()!==state.version.author.trim() || before.text?.trim()!==state.version.text.trim()
        || before.audio!==state.version.audio) delete state.version.requestId;
    writeVersion(state.version);
  }
  document.addEventListener('input',e=>{
    if (['p-account','p-author'].includes(e.target.id)) rememberVersion();
  });
  function attachedVersion(draft) {
    if (!draft.audio) return '';
    return audio(draft.audio)+btn('detach-version','Убрать аудио')+(draft.preview?
      `<div class="p-excerpt"><p>${esc(draft.preview)}</p>${btn('append-transcript','Добавить к тексту')}</div>`:'');
  }

  function ticket() {
    const {s,cast,sources,people}=state;
    const focus=cast.find(p=>p.id===pick.person) || cast.find(p=>p.id==='viktor' && p.missing.length) || cast[0];
    const peopleList=people.filter(p=>!p.narrator);
    const manual=`<details class="p-card" ${focus?'':'open'}><summary>Указать участника в ответе</summary>
      ${select('p-link-src','Исходный ответ',sources.map(x=>[x.id,sourceName(x)]))}
      ${select('p-link-person','Кто упомянут?', [['','Добавить человека'], ...peopleList.map(p=>[p.id,p.name])])}
      <label id="p-newperson" class="p-field">Имя<input class="input" id="p-link-name" maxlength="90" placeholder="Как зовут участника?"></label>
      ${btn('link','Связать с ответом')}</details>`;
    if (!focus) return article('Кто ещё был рядом?', '<p>В рассказе пока нет отмеченных участников. Свяжите имя с конкретным ответом, чтобы пригласить человека дополнить историю.</p>')+manual;
    const src=focus.mentions.find(x=>x.id===pick.source) || focus.missing[0] || focus.mentions[0];
    const ev=state.events.find(e=>e.src?.includes(src.id)&&e.people?.includes(focus.id));
    const question=`В истории «${s.title}» есть эпизод ${ev?'«'+ev.title+'»':'со словами «'+shorten(src.text,100)+'»'}. ${focus.name} тоже там упоминается. Как вы запомнили этот момент?`;
    const versions=focus.versions.filter(v=>v.source===src.id);
    state.focus=focus; state.source=src;
    const draft=state.version=readVersion(s.id,focus.id,src.id);
    pick.person=focus.id; pick.source=src.id;
    return `<div class="p-grid"><div class="p-column">
      ${article('Чей рассказ добавить?', `
        ${select('p-person','Участник',cast.map(p=>[p.id,p.name+' · '+(p.missing.length?'есть вопросы':'версии собраны')]),focus.id)}
        ${select('p-episode','Эпизод',focus.mentions.map(x=>[x.id,sourceName(x)]),src.id)}
        <p class="help">Эпизодов с участием героя — ${focus.mentions.length}. Без второй версии — ${focus.missing.length}.</p>
        <strong>${esc(s.narrator)}</strong>${excerpt(src)}
        ${versions.map(v=>`<strong>${esc(v.author)} · Другая версия</strong>${excerpt(v)}`).join('')}
      `)}
      ${manual}
    </div><div class="p-column">
      <div class="p-card p-letter"><p class="eyebrow">Второй билет · Вопрос семье</p>
        ${field('p-invite','Отредактируйте перед отправкой','Ваш вопрос',question)}
        <div class="od-cluster">${btn('copy','Скопировать вопрос',true)}${btn('suggest','Предложить вопрос')}</div>
        <p class="help">Отправьте вопрос сами. Архив останется закрытым для получателя.</p></div>
      ${article('Другая версия',`<label class="p-field">Кто рассказывает<input class="input" id="p-author" value="${esc(draft.author||'')}" maxlength="90" placeholder="Имя или кем приходится"></label>
        <div class="od-cluster">${btn('mic','Записать голос')}<label class="btn btn-secondary btn-sm p-upload">Загрузить аудио<input id="p-voice" class="visually-hidden" type="file" accept="audio/*"></label></div>
        <div id="p-review"><p class="help" role="status">${draft.audio || draft.text || draft.author?'Черновик в этой вкладке':''}</p><div id="p-attached">${attachedVersion(draft)}</div><div id="p-failed"></div></div>
        ${field('p-account','Слова рассказчика','Добавьте ответ или проверьте расшифровку',draft.text)}
        ${btn('version','Сохранить версию',true)}`)}
    </div></div>`;
  }

  function age() {
    const {s,entries,events,sources}=state;
    const saved=entries.filter(e=>e.kind==='age');
    const prev=saved.at(-1);
    const birthHint=(S.people[s.narratorId]?.note||'').match(/родил[асься]*\s+в\s+(\d{4})/i);
    const n=pick.age ?? prev?.age ?? 20;
    const existing=saved.find(e=>e.age===n);
    const birth=pick.birth || existing?.birth || prev?.birth || Number(birthHint?.[1]) || '';
    const items=birth ? T.timeline(sources,events,birth,n) : [];
    const target=Number(birth)+n;
    const near=items.filter(x=>Math.abs(x.y-target)===Math.abs(items[0].y-target));
    return `<div class="p-card">
      <h2>${esc(s.narrator)} · в мои ${n}</h2>
      <p class="help">Сопоставьте два возраста. Год рождения можно уточнить вручную. Возраст в событиях приблизительный.</p>
      <div class="p-fields">
      <label class="p-field">Мой возраст<input class="input" type="number" id="p-age" min="0" max="120" value="${n}"></label>
      <label class="p-field">Год рождения рассказчика<input class="input" type="number" id="p-birth" min="1600" max="${new Date().getFullYear()}" value="${birth}" placeholder="Например, 1943"></label>
      ${btn('compare','Сопоставить',true)}</div>
      ${saved.length?`<div class="od-cluster">Мои сравнения ${saved.map(v=>btn('past',String(v.age),false,`data-age="${v.age}"`)).join('')}</div>`:''}
    </div>
    <div class="p-grid"><div class="p-column">
      ${article(birth?`${target} · ${s.narrator}`:'Семейная история', near.length ?
        `<p class="eyebrow">${near[0].y===target?'В тот же год жизни':'Ближайшие датированные события'}</p>`+
        near.map(i=>`<strong>${esc(i.title)}</strong><p class="help">${esc(i.date)} · возраст около ${i.y-birth}</p>${excerpt(i.src)}`).join('') :
        `<p>${birth?'В истории пока нет подходящих дат. Уточните в интервью, в каком году произошло событие.':'Укажите год рождения, чтобы увидеть близкие по возрасту события.'}</p>${anchor(s.id,'talk','Продолжить интервью')}`)}
    </div><div class="p-column">${article('Я в этом возрасте',`
      ${field('p-my-story','Мой эпизод','Где вы жили? Кого встретили? Чего боялись?',existing?.text)}
      ${btn('age-save','Сохранить сравнение',true)}
      <p class="help">${near.length?'Какое решение вы приняли бы на месте рассказчика?':'Какой момент вы хотели бы сравнить с жизнью близкого?'}</p>`)}
    </div></div>`;
  }

  function finding(key, question, source='') {
    const saved=state.entries.find(e=>e.kind==='finding' && e.key===key);
    return `<div class="p-finding">${field('find-'+encodeURIComponent(key),question,'Что удалось выяснить?',saved?.text)}
      ${btn('finding',saved?'Обновить уточнение':'Сохранить уточнение',false,`data-key="${esc(key)}" data-ref="${esc(source)}"`)}</div>`;
  }
  function detective() {
    const {s,sources,entries,people}=state;
    const hints=T.clues(sources,entries,people,state.events);
    const cards=(s.clarify||[]).map(c=>article(c.text,
      (S.sources[c.src]?excerpt({...S.sources[c.src],id:c.src}):'')+
      (c.resolved?`<p class="p-ok">${esc(c.resolved==='yes'?c.yesMsg:c.noMsg)}</p>`:
        `<div class="od-cluster">${btn('clarify',c.yes,true,`data-id="${esc(c.id)}" data-value="yes"`)}
        ${btn('clarify',c.no,false,`data-id="${esc(c.id)}" data-value="no"`)}</div>`)));
    return `<div class="p-stack"><p class="help">Сверяем годы, оговорки, похожие имена и вопросы архивиста. Это поводы для проверки. Исходные слова сохраняются.</p>
      ${hints.map(c=>article(c.title,(c.note?`<p>${esc(c.note)}</p>`:'')+excerpt(c.src)+
        (c.other?.kind==='version'?`<strong>${esc(c.other.author)} · Другая версия</strong>`:'')+excerpt(c.other)+
        (c.other?.kind==='version'?`<div>${btn('hypothesis','Сравнить версии',false,`data-version="${esc(c.other.id)}"`)}
          <div class="p-hypothesis" role="status"></div></div>`:'')+finding(c.key,c.question,c.src?.id))).join('')}
      ${cards.join('')}
      ${!hints.length&&!cards.length?article('Явных расхождений пока нет','<p>Добавьте ещё одну версию эпизода или запишите воспоминание с датой.</p>'):''}
      ${anchor(s.id,'ticket','Собрать вторую версию')}</div>`;
  }

  function tagStatus(ph) {
    return pick.tags.has(ph.src)?'Отметки не сохранены':ph.present?'Проверен':'Без отметок';
  }
  function photos() {
    pick.tags ||= new Map();
    const {s,sources,cast,entries,people}=state;
    const photos=T.gallery(s,sources,s.chapters.map(id=>S.chapters[id]),entries).filter(p=>safeImage(p.src));
    const checked=photos.filter(p=>p.present).length;
    const narrator=people.find(p=>p.id===s.narratorId);
    const hidden=T.offCamera(narrator?[...cast,{...narrator,mentions:sources}]:cast,photos);
    state.images=photos;
    const names=Memoir.treeNames(people,p=>p.name.trim().toLowerCase());
    return `<div class="p-grid"><div class="p-column">
      ${article('Кто на фото?',`<p>Отметьте знакомых на каждом снимке. Если это пейзаж, сохраните пустой список.</p>
        <label class="btn btn-primary btn-sm p-upload">Добавить фото<input id="p-upload" type="file" class="visually-hidden" accept="image/jpeg,image/png,image/webp"></label>
        <p class="help" id="p-progress" role="status">Имена отмечаете вы. Лица автоматически не распознаются.</p>`)}
      ${photos.map((ph,i)=>`<article class="p-card p-gallery" data-index="${i}" tabindex="-1">
        <img loading="lazy" src="${esc(ph.src)}" alt="${esc(ph.alt||'Фото из архива')}">
        <h3>Снимок ${i+1} · <span aria-live="polite">${tagStatus(ph)}</span></h3>
        <div class="p-tags">${people.map(p=>`<label><input type="checkbox" value="${esc(p.id)}" ${(pick.tags.get(ph.src) ?? ph.present)?.includes(p.id)?'checked':''}>${esc(names.get(p.id).name)}</label>`).join('')}</div>
        ${btn('tags','Сохранить отметки',false,`data-index="${i}"`)}</article>`).join('')}
      ${!people.length?anchor(s.id,'ticket','Добавить участников'):''}
    </div><div class="p-column">
      ${article('Кто остался за кадром?',`<p>Проверено снимков — ${checked} из ${photos.length}.</p>
        <p class="help">Показываем людей из рассказа, отмеченных не более чем на четверти проверенных снимков. Это не доказывает, кто фотографировал.</p>`)}
      ${hidden.map(p=>article(p.name,`<p>Эпизодов — ${p.mentions.length}. На снимках — ${p.seen} из ${p.total}.</p>
        ${cite(p.mentions[0])}
        ${finding('frame:'+p.id,'Кто держал камеру? Почему этого человека редко видно?',p.mentions[0].id)}`)).join('')}
      ${checked && !hidden.length?'<p class="help">Пока никто не выделяется. Добавьте ещё фотографии или запишите рассказ.</p>':''}
    </div></div>`;
  }

  function cinema() {
    const {s,sources,cast,events}=state;
    const chapter=state.chapter;
    const scenes=T.scenes(chapter?sources.filter(x=>chapter.sources.includes(x.id)):sources);
    if (!scenes.length) return article('Нет ответов для этой главы',anchor(s.id,'cinema','Все эпизоды'));
    const scene=scenes.find(x=>x.src.id===pick.scene)||scenes[0];
    const x=scene.src, idx=scenes.indexOf(scene);
    const who=cast.find(p=>p.mentions.some(m=>m.id===x.id));
    const image=[x.photo,s.cover].find(p=>safeImage(p?.src));
    const ev=events.find(e=>e.src?.includes(x.id));
    state.scenes=scenes;state.scene=scene;state.who=who;
    return `<div class="p-cinema">
      <div class="p-poster">
        ${image?`<img src="${esc(image.src)}" alt="${esc(image.alt||'Фотография из истории')}">`:`<div class="p-print">${icon('i-book')}</div>`}
        <div class="p-stub"><div><small>${esc(ev?.date||'Из разговора')}</small><strong>${scene.featured?'Вологда → Ленинград':esc(s.narrator)}</strong></div><span>${String(idx+1).padStart(2,'0')}</span></div>
      </div>
      <div class="p-column">
        <p class="eyebrow">${chapter?'Глава '+chapter.n+' · '+esc(chapter.title):'Книга, которую можно прожить'} · Эпизод ${idx+1} из ${scenes.length}</p>
        <h2>${scene.featured?'Попутчик':esc(pick.end?ev?.title||s.narrator:'Что было дальше?')}</h2>
        ${!pick.end?`
          <p class="p-quote">${scene.question?'':'«'}${esc(scene.start)}${scene.question?'':'»'}</p>
          <p class="help">${esc(scene.question?'Вопрос интервьюера':s.narrator)}</p>
          <p><strong>${scene.prompt}</strong></p>
          ${scene.choices?`<div class="od-cluster">${scene.choices.map((ch,i)=>btn('reveal',ch,false,`data-i="${i}"`)).join('')}</div>`:
           `${field('p-guess','Ваш вариант','Договоритесь о выборе или запишите свою догадку…')}
           ${btn('reveal','Узнать ответ',true)}`}
        `:`
          ${pick.guess?`<p class="help">Ваш вариант · ${esc(pick.guess)}</p>`:''}
          <p class="help">Как было на самом деле · ${esc(s.narrator)}</p>
          <p class="p-quote">«${esc(scene.end)}»</p>
          <div class="od-cluster">${cite(x)}${audio(x.audio)}</div>
          ${who?btn('perspective',`Другая версия · ${who.name}`,true):''}
          <div class="od-cluster">${btn('rewind','С начала эпизода')}${scenes.length>1?btn('next','Следующий эпизод',!who):''}</div>
        `}
        ${btn('narrate','Прочитать вслух',false,'id="p-say"')}
        <p class="help">Синтез речи. Оригинал доступен после развязки, если есть запись. Ваши догадки в архив не попадают.</p>
      </div>
    </div>${select('p-scenes','Перейти к эпизоду',scenes.map((a,i)=>[a.src.id,`${i+1} · ${shorten(a.src.q||s.narrator)}`]),x.id)}${chapter?anchor(s.id,'cinema','Все эпизоды истории'):''}`;
  }

  async function cancelMic() {
    const current=recording;
    recording=null;
    if(current && !current.started) current.opening.abort();
    if(current?.started) {await PomnuVoice.cancel();toast('Запись второй версии отменена при переходе.');}
  }
  function busyVoice(busy) {
    document.querySelectorAll('#discover button, #discover input, #discover select, #discover textarea').forEach(el=>el.disabled=busy);
  }
  async function receiveAudio(blob) {
    const target=$('#p-review'), sid=active;
    if (!target) return;
    const status=target.querySelector('[role=status]');
    if (!blob.size || !Memoir.audioExt(blob) || blob.size>25*1024*1024) {
      status.textContent='Выберите непустую запись MP3, WAV, M4A, MP4, OGG или WebM до 25 МБ.';
      return;
    }
    status.textContent='Расшифровываем…';
    const failed=$('#p-failed');
    failed.replaceChildren();
    busyVoice(true);
    try {
      let result;
      try {
        result=await API.transcribe(sid,blob);
      } catch(err) {
        // Только запись с подтверждённой длительностью можно приложить без расшифровки.
        if (!err.data?.audio || !err.data.dur) throw err;
        result=err.data;
      }
      if (!target.isConnected) return;
      if (!audio(result.audio)) throw Error('Нет записи');
      const account=$('#p-account'), text=result.text?.trim() || '';
      const separate=text && text!==account.value.trim() && (account.value.trim() || text.length>account.maxLength);
      if (text && !separate && !account.value.trim()) account.value=text;
      status.textContent=separate?'Аудио прикреплено. Расшифровка пока не добавлена к тексту.' :
        text?'Проверьте текст перед сохранением.':'Аудио прикреплено. Проверьте или впишите текст вручную.';
      rememberVersion({audio:result.audio,preview:separate?text:''});
      $('#p-attached').innerHTML=attachedVersion(state.version);
    } catch {
      if (!target.isConnected) return;
      status.textContent=state.version.audio?'Не удалось заменить аудио. Сохранится прежняя запись.':
        'Аудио не прикреплено. Проверьте файл и соединение.';
      const retry=document.createElement('button');
      retry.type='button';
      retry.className='btn btn-secondary btn-sm';
      retry.textContent='Повторить загрузку';
      retry.addEventListener('click',()=>receiveAudio(blob),{once:true});
      const download=document.createElement('button');
      download.type='button';
      download.className='btn btn-ghost btn-sm';
      download.textContent='Скачать новую запись';
      download.addEventListener('click',()=>{
        const link=document.createElement('a');
        link.href=URL.createObjectURL(blob);
        link.download='Помню-запись.'+Memoir.audioExt(blob);
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      });
      failed.append(retry,download);
    } finally {if(target.isConnected)busyVoice(false);}
  }
  async function mic() {
    if(recording) {
      const current=recording;recording=null;
      current.b.disabled=true;current.b.textContent='Записать голос';
      try {
        const result=await PomnuVoice.stop();
        if(current.b.isConnected)await receiveAudio(result.blob);
      } finally {if(current.b.isConnected)busyVoice(false);}
      return;
    }
    const b=$('[data-d="mic"]'), current={b,opening:new AbortController()};
    busyVoice(true);recording=current;
    stopVoice(); stopSpeak();
    document.querySelectorAll('audio').forEach(a=>a.pause());
    const fail=e=>{if(current.b.isConnected){busyVoice(false);b.textContent='Записать голос';toast(e.message);}recording=null;};
    try {
      await PomnuVoice.start(()=>{},()=>mic().catch(fail),fail,null,current.opening.signal);
      if(recording!==current || !b.isConnected){await PomnuVoice.cancel();return;}
      current.started=true; b.disabled=false;b.textContent='Остановить и расшифровать';
    } catch(e){if(recording===current)fail(e);}
  }

  function openRef(id) {
    const entry=S.discoveries[id];
    if (entry?.kind==='version') openSheet(entry.author,`<p class="read">${esc(entry.text)}</p>${audio(entry.audio)}`);
    else if(S.sources[id])openSheet('Исходный ответ',sourceHTML(id));
  }
  async function action(b) {
    const op=b.dataset.d;
    if (op==='cite')return openRef(b.dataset.id);
    if (op==='ask')return await send(b.textContent,true);
    if (op==='clear-chat') {threads.delete(chatSid);return openChat(chatSid);}
    if (op==='mic') return await mic();
    if (op==='narrate') {speak(pick.end?state.scene.end:state.scene.start);return;}
    if (!$('#discover'))return;
    const {s,source,focus,scene}=state;
    const val=id=>$('#p-'+id).value.trim();
    switch(op) {
      case 'copy': {
        const text=val('invite');
        try {await navigator.clipboard.writeText(text);toast('Вопрос скопирован');}
        catch {$('#p-invite').select();toast('Скопируйте выделенный текст');}
        break;
      }
      case 'suggest': {
        const input=$('#p-invite');
        const r=await API.assistant(s.id,`Задай семье один короткий вопрос, чтобы узнать другую версию эпизода с участником «${focus.name}». Основа — «${shorten(source.text,280)}». Верни только вопрос.`,'');
        if (input.isConnected) input.value=r.mode==='ai'?r.answer:`Что вспоминает ${focus.name} об этом эпизоде? Из рассказа: «${shorten(source.text,140)}»`;
        break;
      }
      case 'hypothesis': {
        const box=b.nextElementSibling;
        box.textContent='Сверяю два рассказа…';
        try {
          const result=await API.compare(s.id,b.dataset.version);
          box.innerHTML=`<p class="eyebrow">${result.mode==='ai'?'Версия ИИ · требует проверки':result.mode==='fallback'?'ИИ недоступен · подсказка для проверки':'Подсказка для проверки'}</p>
            <p>${esc(result.difference)}</p><p><strong>Гипотеза.</strong> ${esc(result.hypothesis)}</p>
            <p>${esc(result.question)}</p>`;
        } catch(err) {box.textContent='Не удалось сравнить. Попробуйте ещё раз.';}
        break;
      }
      case 'link': {
        const person=val('link-person');
        const author=person?S.people[person].name:val('link-name');
        if (!author)throw Error('Укажите имя');
        pick.source=val('link-src');
        return save({kind:'participant',person,source:pick.source,author});
      }
      case 'detach-version': {
        rememberVersion({audio:'',preview:''});
        $('#p-attached').replaceChildren();
        $('#p-review [role=status]').textContent='Запись убрана из черновика. Текст оставлен без изменений.';
        $('#p-account').focus();
        break;
      }
      case 'append-transcript': {
        const area=$('#p-account'), preview=b.closest('.p-excerpt');
        const combined=[area.value.trimEnd(),preview.querySelector('p').textContent].filter(Boolean).join('\n\n');
        if (combined.length>area.maxLength) {
          toast('Текст длиннее 5 000 знаков. Сократите его или скопируйте нужный фрагмент.');
          break;
        }
        area.value=combined;
        rememberVersion({preview:''});
        preview.remove();
        if (!$('#p-failed').childElementCount) $('#p-review [role=status]').textContent='Проверьте текст перед сохранением.';
        area.focus();
        area.setSelectionRange(combined.length,combined.length);
        break;
      }
      case 'version': {
        rememberVersion();
        const draft=state.version;
        if (!draft.requestId) {
          draft.requestId=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
          writeVersion(draft);
        }
        try {
          await save({kind:'version',source:source.id,person:focus.id,author:val('author'),
            text:val('account'),audio:draft.audio||'',request_id:draft.requestId});
        } catch(err) {
          if (err.status && err.status<500) throw err;
          throw Error('Не удалось подтвердить сохранение. Повторите его без изменения текста.');
        }
        break;
      }
      case 'age-save':
      case 'compare': {
        const age=Number(val('age')),birth=Number(val('birth'));
        if (!val('age')||!Number.isInteger(age)||age<0||age>120||!Number.isInteger(birth)||birth<1600||birth+age>new Date().getFullYear())
          throw Error('Проверьте возраст и год рождения');
        const text=val('my-story');
        if(op==='age-save'&&!text)throw Error('Добавьте свой эпизод');
        pick.age=age;pick.birth=birth;
        if(op==='age-save')return save({kind:'age', age,birth,text});
        draw();
        if(text && !val('my-story'))$('#p-my-story').value=text;
        break;
      }
      case 'past':pick.age=Number(b.dataset.age);pick.birth=null;draw();break;
      case 'finding':return save({kind:'finding',key:b.dataset.key,source:b.dataset.ref,text:b.closest('.p-finding').querySelector('textarea').value});
      case 'clarify': {
        const res=await API.clarify(s.id,b.dataset.id,b.dataset.value);
        mergeStory(s,res.story);Object.assign(S.people,res.people);Object.assign(S.places,res.places);
        draw();toast('Ответ сохранён');break;
      }
      case 'tags': {
        const image=state.images[+b.dataset.index].src;
        const inputs=[...b.closest('article').querySelectorAll('input')];
        const present=inputs.filter(el=>el.checked).map(el=>el.value);
        inputs.forEach(el=>el.disabled=true);
        try {await save({kind:'photo',image,present});}
        finally {inputs.forEach(el=>el.disabled=false);}
        break;
      }
      case 'reveal':
        pick.end=true;pick.guess=scene.choices?.[b.dataset.i]||$('#p-guess')?.value||'';
        stopSpeak();draw();break;
      case 'perspective':
        pick.person=state.who.id;pick.source=scene.src.id;location.hash=`#/s/${s.id}/discover/ticket`;break;
      case 'next':pick.scene=state.scenes[(state.scenes.indexOf(scene)+1)%state.scenes.length].src.id;
        // fall through
      case 'rewind':pick.end=false;stopSpeak();draw();break;
    }
  }
  async function change(el) {
    if (el.type==='checkbox' && el.closest('.p-gallery')) {
      const card=el.closest('.p-gallery'), ph=state.images[+card.dataset.index];
      const selected=[...card.querySelectorAll('input:checked')].map(input=>input.value);
      if (selected.length===(ph.present?.length ?? 0) && selected.every(id=>ph.present.includes(id))) {
        pick.tags.delete(ph.src);
      } else pick.tags.set(ph.src,selected);
      card.querySelector('h3 span').textContent=tagStatus(ph);
      return;
    }
    if (el.id==='p-chat-story')return openChat(el.value);
    switch(el.id) {
      case 'p-episode':pick.source=el.value;draw();break;
      case 'p-person':pick.person=el.value;delete pick.source;draw();break;
      case 'p-link-person':$('#p-newperson').hidden=!!el.value;break;
      case 'p-scenes':pick.scene=el.value;pick.end=false;stopSpeak();draw();break;
      case 'p-voice': {
        const file=el.files[0];
        el.value='';
        if (file) await receiveAudio(file);
        break;
      }
      case 'p-upload': {
        const file=el.files[0];
        if(!file)return;
        el.value='';
        const progress=$('#p-progress'), sid=active;
        if(!file.size || file.size>10*1024*1024) {
          progress.textContent='Выберите непустой снимок до 10 МБ.';
          return;
        }
        let photo;
        const upload=async()=>{
          if(!progress.isConnected)return;
          progress.textContent=photo?'Добавляем в альбом…':'Загружаем снимок…';
          busyVoice(true);
          try {
            photo ||= await API.upload(file,{galleryStory:sid});
            const result=await API.discovery(sid,{kind:'photo',image:photo.src,checked:false});
            S.discoveries[result.id]=result.entry;
            if(!progress.isConnected)return;
            const known=state.images.findIndex(p=>p.src===photo.src);
            if(known<0) {
              draw();
            } else {
              busyVoice(false);
              progress.textContent='Этот снимок уже есть в альбоме.';
            }
            const index=state.images.findIndex(p=>p.src===photo.src);
            const card=document.querySelectorAll('.p-gallery')[index];
            card?.focus({preventScroll:true});
            card?.scrollIntoView({block:'center'});
            toast(known<0?'Фото добавлено':'Этот снимок уже есть в альбоме');
          } catch(error) {
            if(!progress.isConnected)return;
            busyVoice(false);
            if(error.status && error.status<500 && error.status!==429) {
              progress.textContent=error.message;
              return;
            }
            progress.textContent='Не удалось добавить фото. Проверьте соединение. ';
            const retry=document.createElement('button');
            retry.className='btn btn-secondary btn-sm';
            retry.type='button';
            retry.textContent='Повторить загрузку';
            retry.addEventListener('click',upload,{once:true});
            progress.append(retry);
          }
        };
        await upload();
        break;
      }
    }
  }

  const threads=new Map(), pending=new Set(), drafts=new Map();
  let chatSid;
  const jumpLabels={talk:'Продолжить разговор',chapter:'Открыть главы',archive:'Люди и события'};
  const prompts=['Что спросить дальше?', 'Кого ещё спросить?', 'Проверить даты', 'Как собрать главу?'];
  function openChat(sid) {
    const s=getStory(sid||S.route.sid||chatSid)||homeStory();
    if(!s)return toast('Сначала создайте историю');
    chatSid=s.id;
    const {cast}=readStory(s);
    const missing=cast.find(p=>p.missing.length);
    const advice=missing ? `Кто ещё помнит этот эпизод? В рассказе упоминается ${missing.name}.` : s.continueNote;
    const context=S.stories.length>1
      ? `<label class="p-context"><span aria-hidden="true">${esc(s.title)}</span>${icon('i-chevron-down')}
          <select id="p-chat-story" aria-label="История для вопроса">${options(S.stories.map(st=>[st.id,st.title]),s.id)}</select>
        </label>`
      : `<span class="p-context">${esc(s.title)}</span>`;
    openSheet('Хранитель воспоминаний',`<section class="p-chat">
      ${context}
      <div id="p-log" role="log" aria-label="Разговор с Хранителем" aria-live="polite"></div>
      <form id="p-chat-form" class="p-query">
        <textarea rows="1" maxlength="800" required id="p-query" autocomplete="off" enterkeyhint="send"
          aria-label="Вопрос об истории" placeholder="Спросите об истории…"></textarea>
        <button type="submit" class="btn btn-primary" aria-label="Спросить" disabled>${icon('i-arrow-up')}</button>
      </form>
      <div class="p-chat-tools">
        <details class="p-questions">
          <summary>Подсказки ${icon('i-chevron-down')}</summary>
          <div class="p-prompts">
            ${prompts.map(x=>btn('ask',x)).join('')}
            ${advice?`<p>${esc(advice)}</p>`:''}
            ${anchor(s.id,missing?'ticket':'talk',missing?'Кого ещё расспросить':'Перейти к интервью')}
          </div>
        </details>
        <button type="button" data-d="clear-chat" class="p-clear" hidden aria-label="Очистить чат об этой истории">Очистить чат</button>
      </div>
    </section>`);
    $('#sheetTitle').insertAdjacentHTML('afterbegin','<svg class="spark" aria-hidden="true"><use href="#spark"></use></svg>');
    const query=$('#p-query'), form=$('#p-chat-form');
    query.value=drafts.get(s.id)||'';
    query.oninput=()=>{
      if(query.value)drafts.set(s.id,query.value);
      else drafts.delete(s.id);
      updateComposer();
    };
    query.onkeydown=e=>{
      if(e.key==='Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        form.requestSubmit();
      }
    };
    form.onsubmit=e=>{e.preventDefault();send(query.value);};
    paintChat();
    if(!matchMedia('(pointer:coarse)').matches && !query.disabled)query.focus({preventScroll:true});
  }
  function updateComposer() {
    const query=$('#p-query');
    query.style.height='auto';
    query.style.height=query.scrollHeight+'px';
    $('#p-chat-form button').disabled=query.disabled || !query.value.trim();
  }
  function chatMessage(m) {
    const question=`<div class="p-ask">${esc(m.question)}</div>`;
    if(!m.reply)return question+`<p class="help">${m.failed?'Не удалось получить ответ. Повторите вопрос.':'Сверяю с архивом…'}</p>`;
    const {mode,answer,refs,page}=m.reply;
    const sources=refs.filter(id=>S.sources[id]||S.discoveries[id])
      .map(id=>cite({...(S.sources[id]||S.discoveries[id]),id}));
    const label=mode==='ai'?'ИИ · по материалам истории':mode==='fallback'?'ИИ недоступен · поиск по архиву':'Поиск по архиву';
    const origin=mode==='ai'?'ИИ · ':mode==='fallback'?'ИИ недоступен · ':'';
    const next=pages[page]?.[0]||jumpLabels[page];
    return question+`<div class="p-reply">
      <p>${esc(answer)}</p>
      ${sources.length?`<details><summary>${origin}Источники · ${sources.length} ${icon('i-chevron-down')}</summary>${sources.join('')}</details>`:`<small>${label}</small>`}
      ${next?anchor(chatSid,page,next):''}
    </div>`;
  }
  function paintChat() {
    const log=$('#p-log');
    if (!log)return;
    const busy=pending.has(chatSid), messages=threads.get(chatSid)||[];
    $('#sheetTitle .spark').classList.toggle('thinking',busy);
    log.innerHTML=messages.map(chatMessage).join('');
    log.hidden=!messages.length;
    $('.p-clear').hidden=!messages.length;
    $('#p-query').disabled=busy;
    document.querySelectorAll('.p-chat [data-d]').forEach(b=>b.disabled=busy);
    updateComposer();
    const last=log.lastElementChild?.previousElementSibling;
    if(last)log.scrollTop=last.offsetTop;
  }
  async function send(q,preset=false) {
    const sid=chatSid;
    if(!q.trim() || pending.has(sid))return;
    const msgs=threads.get(sid)||[];
    const previous=msgs.at(-1)?.question||'';
    const m={question:q.trim()};
    pending.add(sid);$('#ask-pomnu').classList.add('thinking');msgs.push(m);threads.set(sid,msgs.slice(-18));
    $('.p-questions').open=false;
    if(!preset) { drafts.delete(sid); $('#p-query').value=''; }
    paintChat();
    try {
      m.reply=await API.assistant(sid,m.question,previous);
      if (m.reply.refs.length && !document.documentElement.matches('.still,.keyboard')) {
        const light=$('#sheet[open] #p-log') && sid===chatSid ? $('#sheetTitle .spark') : $('#ask-pomnu .spark');
        light?.classList.add('found');
        light?.addEventListener('animationend',()=>light.classList.remove('found'),{once:true});
      }
    }
    catch {
      m.failed=true;
      if(!preset) {
        drafts.set(sid,q);
        if(chatSid===sid && $('#p-query'))$('#p-query').value=q;
      }
    }
    finally {
      pending.delete(sid);
      $('#ask-pomnu').classList.toggle('thinking',!!pending.size);
      if(chatSid===sid && $('#sheet[open] #p-log')) {
        paintChat();
        if(document.activeElement===document.body && !matchMedia('(pointer:coarse)').matches)
          $('#p-query').focus({preventScroll:true});
      }
    }
  }

  $('#ask-pomnu').onclick=()=>{
    if(recording || getStory(S.route.sid)?.talk.rec==='recording')return toast('Сначала остановите запись');
    openChat();
  };
  document.addEventListener('click',async e=>{
    const b=e.target.closest('[data-d]');
    if(!b||b.disabled)return;
    b.disabled=true;
    try {await action(b);}
    catch(err){toast(err.message || 'Попробуйте ещё раз');}
    finally {if(b.isConnected && (!recording || b===recording.b))b.disabled=false;}
  });
  document.addEventListener('change',e=>{change(e.target).catch(err=>toast(err.message));});
  document.addEventListener('play',e=>{
    if (e.target.tagName==='AUDIO'){
      stopVoice();stopSpeak();
      document.querySelectorAll('audio').forEach(a=>{if(a!==e.target)a.pause();});
    }
  },true);
  window.addEventListener('beforeunload',e=>{if(recording){e.preventDefault();e.returnValue='';}});
  return {home,html,leave,homeStory};
};
