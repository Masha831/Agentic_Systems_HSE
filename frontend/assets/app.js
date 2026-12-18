/* «Помню»: маршруты, голосовой разговор через API,
   сборка главы, люди / места и события. Данные — assets/data.js. */
(function () {
  'use strict';

  const D = window.POMNU;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- утилиты ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const escRe = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const icon = (id, cls = '') => `<svg class="ico ${cls}" aria-hidden="true" focusable="false"><use href="#${id}"></use></svg>`;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const arr = (v) => (Array.isArray(v) ? v : []);
  function plural(n, one, few, many) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }
  const fmtTime = (sec) => { const s = Math.max(0, Math.round(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const parseDur = (d) => { const p = String(d || '0:00').split(':').map(Number); return (p[0] || 0) * 60 + (p[1] || 0); };
  const initials = (e) => {
    const caps = e.name.split(/\s+/).filter((w) => /^[А-ЯЁA-Z]/.test(w));
    return caps.length ? caps.slice(0, 2).map((w) => w[0]).join('') : e.name.charAt(0).toUpperCase();
  };
  const TOK = /\[\[(p|l):([^|\]]+)\|([^\]]+)\]\]/g;
  const plain = (str) => String(str).replace(TOK, '$3');

  /* ---------- состояние ---------- */
  function newTalk(session) {
    return { session, pos: 0, turns: [], rec: 'idle', photo: null, photoQ: null, draft: '', dur: 0, step: 0, failed: false, recStart: 0 };
  }
  const S = {
    stories: D.stories.map((s) => Object.assign(clone(s), { demo: !D.server, talk: Object.assign(newTalk(s.interview?.session || s.sessions.length + 1), {turns: clone(s.interview?.turns || []), photo: s.interview?.photo || null}) })),
    people: clone(D.people),
    places: clone(D.places),
    events: clone(D.events),
    sources: clone(D.sources),
    chapters: clone(D.chapters),
    discoveries: clone(D.discoveries || {}),
    fresh: new Set(),
    scroll: {},
    edit: false,
    editing: null,
    slot: null,
    route: { view: 'home' },
    first: true,
    lastFocus: null,
    timers: {}
  };
  const getStory = (id) => S.stories.find((s) => s.id === id);
  const typeOf = (s) => D.types[s.type];
  const list = (obj, sid) => Object.keys(obj).filter((id) => obj[id].story === sid).map((id) => Object.assign({ id }, obj[id]));
  const storyPeople = (sid) => list(S.people, sid);
  const storyPlaces = (sid) => list(S.places, sid);
  const storySources = (sid) => list(S.sources, sid).sort((a, b) => a.session - b.session || a.n - b.n);
  const storyEvents = (sid) => S.events.filter((e) => e.story === sid).sort((a, b) => (a.sort || 9999) - (b.sort || 9999));
  const srcLabel = (id) => { const x = S.sources[id]; return x ? `Ответ ${x.n} · сессия ${x.session}` : ''; };
  function mentions(kind, id) {
    const e = kind === 'p' ? S.people[id] : S.places[id];
    if (!e) return [];
    const srcs = storySources(e.story);
    if (kind === 'p' && e.narrator) return srcs;
    return srcs.filter((x) => (kind === 'p' ? arr(x.people) : arr(x.places)).includes(id));
  }
  /* id сущности из сценария: существующий — как есть, новый в новой истории — с префиксом истории */
  function rid(s, id) {
    if (S.people[id] || S.places[id]) return id;
    return s.demo ? id : `${s.id}-${id}`;
  }
  const narratorLine = (s) => (s.relation === 'я' ? 'Рассказываете вы' : `Рассказывает ${s.narrator}${s.relation ? ` · ${s.relation}` : ''}`);
  const sessionsWord = (s) => { const n = s.sessions.length; return n ? `${n} ${plural(n, 'сессия', 'сессии', 'сессий')} разговора` : 'первая сессия'; };
  function currentQuestion(s) {
    return s.interview?.question || null;
  }

  /* ---------- общие кусочки разметки ---------- */
  function navHTML(active) {
    const talk=S.route.view==='talk' && getStory(active)?.talk;
    return `
      <a class="brand" href="#/" aria-label="Помню — на главную"><span>Помню</span></a>
      <nav aria-label="Основная навигация">${album.links(S.route,true)}</nav>
      ${talk?`<div class="od-stack">
        <button class="word-btn" data-action="decline"${locked(talk)||talk.loadingQuestion||talk.typedDraft?.trim()?' disabled':''}>Не обсуждать эту тему</button>
        <button class="word-btn" data-action="materials">Материалы и темы</button>
        ${D.server?'<button class="word-btn" data-action="trace">Журнал агентов</button>':''}
      </div>`:''}
      <button type="button" data-album-motion class="motion-switch" aria-label="Анимация"></button>
      <div class="nav-foot">
        <p class="demo-label help">Деморежим агентов. Ответы и главы сохраняются.</p>
        <button class="btn btn-primary btn-block" type="button" data-action="create">${icon('i-plus')}<span>Новая история</span></button>
        ${D.server?account.menu():''}
      </div>`;
  }
  function srcChip(id, frag) {
    if (!S.sources[id]) return '';
    return `<button class="src-chip" type="button" data-action="source" data-src="${esc(id)}"${frag ? ` data-frag="${esc(frag)}"` : ''}>${icon('i-mic', 'ico-sm')}<span>${esc(srcLabel(id))}</span></button>`;
  }
  function voiceBtn(key, dur, name) {
    return `<button class="voice" type="button" data-action="play" data-key="${esc(key)}" data-dur="${esc(dur)}" aria-pressed="false" aria-label="${esc(name)}, ${esc(dur)}"><span class="pp">${icon('i-play', 'ico-sm')}</span><span class="voice-txt"><span class="v-name">${esc(name)}</span><span class="v-dur">${esc(dur)}</span></span><span class="voice-track" aria-hidden="true"><i></i></span></button>`;
  }
  function audioCopy(record) {
    const copy = Memoir.downloadAudio(record.audio, record.blob, record.blobUrl);
    return copy ? `<a class="icon-btn recording-copy" href="${esc(copy.href)}" download="${esc(copy.name)}" aria-label="Скачать запись" title="Скачать запись">${icon('i-download')}</a>` : '';
  }
  const whoBtn = (s, id) => {
    const p = S.people[id];
    return `<button class="who" type="button" data-action="person" data-id="${esc(id)}"><span class="avatar t-${s.type}" aria-hidden="true">${esc(initials(p))}</span><span>${esc(p.name)}</span></button>`;
  };
  const placeBtn = (s, id) => {
    const p = S.places[id];
    return `<button class="who" type="button" data-action="place" data-id="${esc(id)}"><span class="avatar avatar-place t-${s.type}" aria-hidden="true">${icon('i-pin', 'ico-sm')}</span><span>${esc(p.name)}</span></button>`;
  };
  // Пунктуация за именем должна переноситься вместе с кнопкой.
  const linkedTerm = new RegExp(TOK.source + '([.,:;!?»…)]*)', 'g');
  function renderTokens(str) {
    return esc(str).replace(linkedTerm, (m, k, id, label, punctuation) => {
      const ok = k === 'p' ? S.people[id] : S.places[id];
      if (!ok) return label + punctuation;
      const link = `<button type="button" class="mention${k === 'l' ? ' is-place' : ''}" data-action="mention" data-kind="${k}" data-id="${id}" aria-haspopup="dialog" aria-expanded="false">${label}</button>`;
      return punctuation ? `<span class="keep-term">${link}${punctuation}</span>` : link;
    });
  }
  const approxDate = (e) => `${e.approx && e.sort ? '≈ ' : ''}${e.date}`;

  /* ---------- история: шапка и вкладки ---------- */
  function storyHTML(r) {
    const s = getStory(r.sid);
    if (r.view==='talk') return talkHTML(s);
    if (r.view==='archive' && r.sub==='tree') return album.tree(s,r.chapter);
    const T = typeOf(s);
    const tabs = [
      ['talk', 'i-mic', 'Разговор'],
      ['chapter', 'i-book', 'Главы'],
      ['archive', T.primary === 'places' ? 'i-pin' : 'i-users', T.archive],
      ['discover', 'i-star-pomnu', 'Открытия']
    ];
    const tabsHTML = tabs.map(([v, ic, label]) => `<a class="tab" href="#/s/${s.id}/${v}"${r.view === v ? ' aria-current="page"' : ''}>${icon(ic)}<span>${esc(label)}</span></a>`).join('');
    if (r.view === 'chapter' && s.chapters.length) {
      return `<div class="page reader">${chapterHTML(s, r.sub, tabs)}</div>`;
    }
    let body;
    if (r.view === 'chapter') body = chapterHTML(s, r.sub);
    else if (r.view === 'archive') body = archiveHTML(s, r.sub);
    else if (r.view === 'discover') body = discover.html(s, r.sub, r.chapter);

    return `<div class="page">
      <header class="story-head">
        <nav class="crumbs" aria-label="Путь"><a href="#/library">Оглавление</a>${icon('i-chevron-right', 'ico-sm')}<span>${esc(T.plural)}</span></nav>
        <div class="od-stack" style="--od-gap:12px">
          <span class="tbadge t-${s.type}">${icon(T.icon, 'ico-sm')}${esc(T.label)}</span>
          <h1 tabindex="-1">${esc(s.title)}</h1>
          <p class="story-sub">${esc(narratorLine(s))} · ${esc(sessionsWord(s))}</p>
        </div>
        <nav class="tabs" aria-label="Разделы истории">${tabsHTML}</nav>
      </header>
      ${body}
    </div>`;
  }

  /* ---------- разговор ---------- */
  const locked = (t) => !!t.pendingAnswer || (t.rec !== 'idle' && t.rec !== 'typing');

  function talkHTML(s) {
    if (s.talk.rec==='assembling' || s.talk.readyChapter) {
      const id=s.talk.readyChapter;
      return `<div class="page"><section class="empty-card" role="status">
        <h1 tabindex="-1">${id?'Глава готова':'Собираем главу…'}</h1>
        ${id?`<a class="btn btn-primary btn-wrap" href="#/s/${esc(s.id)}/chapter/${esc(id)}">Открыть главу</a>
          <button class="btn btn-ghost" data-action="next-conversation">Начать новый разговор</button>`:
          '<p class="help">Можно перейти к другим историям. Глава появится в оглавлении.</p><a class="btn btn-secondary" href="#/library">Оглавление</a>'}
      </section></div>`;
    }
    const t=s.talk, q=currentQuestion(s);
    const answers=storySources(s.id).filter(x=>x.session===t.session && !x.intro);
    const busy=locked(t) || !!t.loadingQuestion, pending=s.clarify.filter(c=>!c.resolved).length;
    const disable=busy || t.typedDraft?.trim() ? ' disabled' : '';
    const transcript = t.rec==='review' || t.pendingAnswer ? '' : answers.map(x=>`<button class="noted" data-action="source" data-src="${esc(x.id)}" title="Исходная запись">${esc(x.text)}</button>`).join('');
    const active=['recording','stopping','saving','processing'].includes(t.rec);
    const live=t.rec==='saving' ? t.pendingAnswer?.text : t.liveText;
    const canWrite=t.rec==='idle' && q && !t.pendingPhoto;
    return `<article class="conversation">
      <section class="notebook" aria-label="Ваш рассказ">
        <div id="recorder" tabindex="-1">
          <div class="transcript${transcript?' has-text':''}" id="transcript">
            ${transcript}
            ${active?`<p id="liveTranscript">${esc(live || (t.rec==='recording' && liveStt ? 'Слушаю…' : ''))}</p>`:''}
            ${canWrite?`<button type="button" class="first-line" data-action="rec-type" aria-label="${t.typedDraft?.trim()?'Вернуться к тексту':'Начать писать'}">${t.typedDraft?.trim()?'Вернуться к тексту…':answers.length?'Продолжить рассказ…':'Я помню…'}</button>`:''}
          </div>
          ${q || t.pendingPhoto ? recorderHTML(s) : t.loadingQuestion ? '' : `<button class="btn btn-secondary" data-action="question-retry">Получить вопрос</button>`}
        </div>
      </section>
      <section class="quiet-question" aria-labelledby="qText">
        <p class="folio-label">${icon('ink-mark')}Глава ${s.chapters.length+1} · Черновик</p>
        ${t.photo ? `<figure class="memory-photo"><img src="${esc(t.photo.src)}" alt="Фотография к рассказу"><button class="icon-btn" type="button" aria-label="Убрать фото" data-action="remove-photo"${busy?' disabled':''}>${icon('i-x')}</button></figure>`:''}
        <h1 id="qText" tabindex="-1" aria-live="polite">${esc(t.liveQuestion || q?.text || 'Подбираем вопрос…')}</h1>
        <div class="question-options">
          ${q?`<button class="word-btn" type="button" data-action="skip"${disable}>Другой вопрос ${icon('i-refresh','ico-sm')}</button>`:''}
          ${pending?`<button class="word-btn" data-action="clarifications"${busy?' disabled':''}>Уточнить · ${pending}</button>`:''}
        </div>
      </section>
      ${answers.length && !busy?`<footer class="talk-end"><button class="btn btn-primary" data-action="finish"${disable}>Собрать главу ${icon('i-arrow-right','ico-sm')}</button></footer>`:''}
    </article>`;
  }

  function showTally(s, kind) {
    const people=kind==='people', all=people ? storyPeople(s.id).filter(p=>!p.narrator) : storyPlaces(s.id);
    const candidates=s.talk.cue?.[kind] || [];
    openSheet(people?'Люди':'Места',`
      ${candidates.length?`<section><p class="help">В текущей записи · предварительно</p>${candidates.map(name=>`<p>${esc(name)}</p>`).join('')}</section>`:''}
      ${all.length?`<ul class="ent-list">${all.map(x=>entRow(people?'p':'l',x,s)).join('')}</ul>`:
        candidates.length?'':'<p class="help">Здесь появятся упоминания из этой истории.</p>'}
      ${s.talk.rec!=='recording'?`<a class="text-link" href="#/s/${s.id}/archive/${kind}">Открыть архив ${icon('i-arrow-right')}</a>`:''}`);
  }


  function stepsHTML(steps, k, label) {
    return `<ol class="steps" aria-label="${esc(label)}">${steps.map((l, i) => {
      const st = i < k ? 'done' : i === k ? 'active' : 'wait';
      const sr = st === 'done' ? 'готово' : st === 'active' ? 'выполняется' : 'ожидает';
      return `<li class="step is-${st}"><span class="step-ico" aria-hidden="true">${st === 'done' ? icon('i-check', 'ico-sm') : ''}</span><span>${esc(l)}</span><span class="visually-hidden"> — ${sr}</span></li>`;
    }).join('')}</ol>`;
  }

  let voiceHealth;
  function updateVoiceStatus() {
    const status = $('#voiceStatus');
    if (!status) return;
    status.textContent = !voiceHealth ? '' :
      voiceHealth.stt_mock ? 'Деморежим · после записи введите текст вручную.' :
      liveStt ? '' : 'Текст появится после записи.';
  }
  let liveStt = false; // GET /api/health → live_stt: живой текст только при ключе Yandex SpeechKit v3
  function attachmentHTML(t) {
    const busy=locked(t) || !!t.loadingQuestion;
    const disable=busy || t.typedDraft?.trim() ? ' disabled' : '';
    return `<details class="extra-options">
            <summary aria-label="Прикрепить фото или аудио" title="Прикрепить фото или аудио">${icon('i-clip')}</summary>
            <div>
              <button data-action="attach"${busy?' disabled':''}>${icon('i-image')}${t.photo?'Заменить фото':'Добавить фото'}</button>
              <button data-action="audio-upload"${disable}>${icon('i-mic')}Загрузить аудио</button>
            </div>
          </details>
          <input id="audioUpload" type="file" accept=".webm,.ogg,.wav,.mp3,.m4a,.mp4" hidden>`;
  }

  function recorderHTML(s) {
    const t = s.talk;
    if (t.rec==='photo-error') {
      return `<div class="od-stack" style="--od-gap:12px">
        <p class="help" role="alert">Загрузка фото не завершена. ${t.photo?'Прежний снимок остаётся у ответа.':''} ${t.localSaved?'Снимок для повторной загрузки сохранён на устройстве.':'До повторной попытки оставьте вкладку открытой.'}</p>
        <div class="od-cluster">
          <button type="button" class="btn btn-primary" data-action="photo-retry">Повторить загрузку</button>
          <button type="button" class="btn btn-ghost" data-action="photo-cancel">${t.photo?'Оставить прежнее фото':'Продолжить без фото'}</button>
        </div>
      </div>`;
    }
    if (['starting', 'stopping', 'saving', 'skipping', 'uploading', 'loading'].includes(t.rec)) {
      const labels = {starting: 'Разрешите доступ к микрофону…', stopping: 'Завершаем расшифровку и сохраняем запись…',
        saving: 'Сохраняем ответ, ищем людей и готовим следующий вопрос…', skipping: 'Готовим другой вопрос…',
        uploading: 'Загружаем и рассматриваем фотографию…', loading: 'Получаем вопрос…'};
      return `<p class="help" role="status" aria-live="polite">${esc(labels[t.rec])}</p>
        ${t.rec==='uploading'?'<button class="btn btn-ghost btn-sm" type="button" data-action="photo-cancel">Отменить загрузку</button>':''}
        ${t.rec==='starting'?'<button class="btn btn-ghost btn-sm" type="button" data-action="rec-cancel">Отмена</button>':''}`;
    }
    if (t.rec === 'recording') {
      return `<div class="rec-row">
          <button class="rec-btn is-recording" type="button" data-action="rec-stop" aria-label="Остановить запись">${icon('i-stop')}</button>
          <div class="od-field" style="--od-gap:6px"><span class="live-dot">Идёт запись</span><span class="timer" id="recTimer">0:00</span></div>
          <div class="levels" id="levels" aria-hidden="true">${'<i></i>'.repeat(28)}</div>
        </div>
        <p class="help" id="liveStatus" role="status">${esc(t.liveStatus || (!liveStt ? 'Текст появится после остановки записи.' : 'После остановки запись сохранится автоматически.'))}</p>
        <div class="rec-foot"><button class="btn btn-ghost btn-sm" type="button" data-action="rec-cancel">${icon('i-x')}<span>Отменить запись</span></button></div>`;
    }
    if (t.rec === 'processing') {
      return `<p class="help" role="status">${t.audio ? 'Повторно расшифровываем сохранённую запись…' : 'Передаём запись и расшифровываем речь…'}</p>`;
    }
    if (t.rec === 'error') {
      return `<div class="alert" role="alert">${icon('i-alert')}
        <div class="od-stack" style="--od-gap:4px">
          <strong>Не получилось расшифровать запись</strong>
          <span>${esc(t.error || 'Попробуйте снова.')} ${t.audio ? 'Исходная запись сохранена на сервере.' : t.localSaved ? 'Запись сохранена на этом устройстве.' : 'Скачайте запись до закрытия вкладки.'}</span>
          <div class="player">${voiceBtn('draft', fmtTime(t.dur), 'Прослушать')}${audioCopy(t)}</div>
          <div class="od-cluster" style="margin-top:8px">
            <button class="btn btn-primary btn-sm" type="button" data-action="rec-retry">${icon('i-refresh')}<span>Повторить расшифровку</span></button>
            ${t.audio && t.canTranscribe ? '<button class="btn btn-secondary btn-sm" type="button" data-action="rec-manual">Ввести текст вручную</button>' : ''}
            <button class="btn btn-secondary btn-sm" type="button" data-action="rec-again"${t.pendingAnswer ? ' disabled' : ''}>Записать заново</button>
          </div>
        </div>
      </div>`;
    }
    if (t.rec === 'review') {
      return `<div class="answer-review">
        <textarea class="input" id="draft" rows="2" lang="ru" aria-label="Расшифровка" placeholder="Введите текст записи…"${t.pendingAnswer?' readonly':''}>${esc(t.draft)}</textarea>
        ${t.saveError?`<p class="save-note" role="alert">${esc(t.saveError)}</p>`:''}
        <div class="review-actions">
          ${voiceBtn('draft',fmtTime(t.dur),'Прослушать ответ')}
          ${audioCopy(t)}
          ${t.pendingAnswer?'':`<button class="icon-btn" type="button" data-action="rec-again" title="Записать заново" aria-label="Записать заново">${icon('i-refresh')}</button>`}
          <button class="btn btn-primary" type="button" data-action="save-answer">${t.pendingAnswer?'Повторить':'Сохранить'}</button>
        </div>
      </div>`;
    }
    if (t.rec === 'typing') {
      return `${t.saveError ? `<p class="save-note" role="alert">${esc(t.saveError)}</p>` : ''}<div class="field" style="margin:0">
          <textarea class="input" id="typed" rows="3" lang="ru" aria-label="Ваш ответ" placeholder="${t.turns.length?'Продолжить рассказ…':'Я помню…'}"${t.pendingAnswer ? ' readonly' : ''} aria-describedby="typedErr">${esc(t.typedDraft || '')}</textarea>
          <p class="err" id="typedErr" hidden>${icon('i-alert', 'ico-sm')}<span>Напишите хотя бы пару слов — или вернитесь к записи голосом.</span></p>
        </div>
        <div class="od-cluster answer-tools">
          <button class="btn btn-primary" type="button" data-action="save-typed" aria-label="Сохранить ответ" title="Сохранить ответ (⌘ / Ctrl + Enter)">${t.pendingAnswer?'Повторить':'Сохранить'}</button>
          <button class="btn btn-ghost" type="button" data-action="rec-idle" aria-label="Ответить голосом" title="Ответить голосом"${t.pendingAnswer || t.typedDraft?.trim() ? ' disabled' : ''}>${icon('i-mic')}</button>
          ${t.pendingAnswer?'':attachmentHTML(t)}
        </div>`;
    }
    return `<div class="rec-row answer-tools">
        <button class="word-btn" type="button" title="После остановки запись сохранится автоматически" data-action="rec-start" aria-label="Записать ответ"${t.typedDraft?.trim()?" disabled":""}>${icon('i-mic')}Голосом</button>
        ${attachmentHTML(t)}
      </div>
      <p class="help" id="voiceStatus"></p>`;
  }

  function entRow(kind, e, s) {
    const av = kind === 'p'
      ? `<span class="avatar t-${s.type}" aria-hidden="true">${esc(initials(e))}</span>`
      : `<span class="avatar avatar-place t-${s.type}" aria-hidden="true">${icon('i-pin', 'ico-sm')}</span>`;
    return `<li><button class="ent-row" type="button" data-action="${kind === 'p' ? 'person' : 'place'}" data-id="${esc(e.id)}">${av}<span class="od-field od-fill"><span class="ent-name od-truncate">${esc(e.name)}</span><span class="ent-role od-truncate">${esc(e.role)}</span></span>${S.fresh.has(e.id) ? '<span class="pill pill-new">Новое</span>' : ''}</button></li>`;
  }

  function materialsHTML(s) {
    const T = typeOf(s);
    const freshFirst = (a, b) => Number(S.fresh.has(b.id)) - Number(S.fresh.has(a.id));
    const people = storyPeople(s.id).sort(freshFirst);
    const places = storyPlaces(s.id).sort(freshFirst);
    const allEvents = storyEvents(s.id);
    const evs = allEvents.slice().sort((a, b) => freshFirst(a, b) || (b.sort || 0) - (a.sort || 0)).slice(0, 4);
    const pending = s.clarify.filter((c) => !c.resolved);
    const done = s.clarify.filter((c) => c.resolved);

    const clar = `<section class="mat-sec" aria-labelledby="mc">
      <h3 id="mc" tabindex="-1">Нужно уточнить <span class="count">${pending.length}</span></h3>
      ${pending.length ? pending.map((c) => `<div class="clarify">
          <p>${esc(c.text)}</p>
          ${c.src && S.sources[c.src] ? `<span class="src-link">${srcChip(c.src)}</span>` : ''}
          <div class="od-cluster">
            <button class="btn btn-secondary btn-sm" type="button" data-action="clarify" data-id="${esc(c.id)}" data-v="yes">${esc(c.yes)}</button>
            <button class="btn btn-ghost btn-sm" type="button" data-action="clarify" data-id="${esc(c.id)}" data-v="no">${esc(c.no)}</button>
          </div>
        </div>`).join('') : '<p class="help">Сейчас уточнять нечего — все связи понятны.</p>'}
      ${done.length ? `<ul class="ent-list">${done.map((c) => `<li class="resolved">${icon('i-check', 'ico-sm')}<span>${esc(c.resolved === 'yes' ? c.yesMsg : c.noMsg)}</span></li>`).join('')}</ul>` : ''}
    </section>`;

    const secP = `<section class="mat-sec" aria-labelledby="mp"><h3 id="mp">Люди <span class="count">${people.length}</span></h3>
      ${people.length ? `<ul class="ent-list">${people.slice(0, 6).map((p) => entRow('p', p, s)).join('')}</ul>` : '<p class="help">Люди появятся, когда вы назовёте их в рассказе.</p>'}</section>`;
    const secL = `<section class="mat-sec" aria-labelledby="ml"><h3 id="ml">Места <span class="count">${places.length}</span></h3>
      ${places.length ? `<ul class="ent-list">${places.slice(0, 6).map((p) => entRow('l', p, s)).join('')}</ul>` : '<p class="help">Места появятся, когда в рассказе прозвучат город, улица или дом.</p>'}</section>`;
    const secE = `<section class="mat-sec" aria-labelledby="me"><h3 id="me">События <span class="count">${allEvents.length}</span></h3>
      ${evs.length ? `<ul class="ent-list">${evs.map((e) => `<li><a class="ent-row" href="#/s/${s.id}/archive/timeline"><span class="avatar avatar-place t-neutral" aria-hidden="true">${icon('i-calendar', 'ico-sm')}</span><span class="od-field od-fill"><span class="ent-name">${esc(e.title)}</span><span class="ent-role">${esc(approxDate(e))}${e.approx && e.sort ? ' · примерно' : ''}</span></span>${S.fresh.has(e.id) ? '<span class="pill pill-new">Новое</span>' : ''}</a></li>`).join('')}</ul>` : '<p class="help">События появятся после первых ответов.</p>'}</section>`;

    const ST = { current: ['i-mic', 'Сейчас'], later: ['i-clock', 'Позже'], done: ['i-check', 'Рассказано'], declined: ['i-minus-circle', 'Не обсуждаем'] };
    const order = { current: 0, later: 1, declined: 2, done: 3 };
    const topics = s.topics.slice().sort((a, b) => order[a.status] - order[b.status]);
    const secT = `<section class="mat-sec" aria-labelledby="mt"><h3 id="mt">Темы разговора</h3>
      ${topics.length ? `<ul class="topics">${topics.map((tp) => `<li class="topic is-${tp.status}">${icon(ST[tp.status][0], 'ico-sm')}<span class="topic-title">${esc(tp.title)}</span><span class="topic-st">${ST[tp.status][1]}</span></li>`).join('')}</ul>` : '<p class="help">Темы появятся после первого ответа.</p>'}</section>`;

    const ents = T.primary === 'places' ? secL + secP : secP + secL;
    return `<aside class="materials" id="materials" aria-labelledby="matTitle" tabindex="-1">
      <div class="mat-head"><h2 id="matTitle">Из разговора</h2><p class="help">Архивист обновляет список после каждого ответа. Похожих людей он не объединяет сам — спрашивает.</p></div>
      ${clar}${ents}${secE}${secT}
      <a class="btn btn-secondary btn-block" href="#/s/${s.id}/archive"><span>${esc(T.archive)}</span>${icon('i-arrow-right')}</a>
    </aside>`;
  }

  /* ---------- главы ---------- */
  function reference(ch, id) {
    if (!S.sources[id]) return '';
    const index = ch.sources.indexOf(id);
    const label = esc(srcLabel(id));
    return `&#8288;<button class="reference" type="button" data-action="source" data-src="${esc(id)}" title="${label}" aria-label="Открыть источник${index<0?'':' '+(index+1)}. ${label}">${index<0?'*':index+1}</button>`;
  }

  const chapterDrafts=Memoir.chapterDrafts();
  function originalText(ch,field) {
    if (field==='title') return ch.title;
    const block=ch.blocks[Number(field)];
    return block?.t==='p' ? plain(block.text) : null;
  }
  function draftNotice(ch) {
    const d=chapterDrafts.read(ch.id);
    if (!d || S.editing) return '';
    const original=originalText(ch,d.field);
    if (original===d.value) { chapterDrafts.clear(ch.id,d); return ''; }
    const target=`data-ch="${esc(ch.id)}" data-i="${esc(d.field)}"`;
    const conflict=original!==d.base;
    return `<div class="chapter-recovery" role="status">
      <p>${conflict?'Сохранённый текст изменился. Сравните версии перед сохранением.':
        d.field==='title'?'В этой вкладке осталась правка названия.':'В этой вкладке осталась правка абзаца.'}</p>
      ${conflict?`<details open><summary>Сравнить версии</summary><h4>В книге</h4><p>${esc(original??'Абзац удалён')}</p><h4>Ваш черновик</h4><p>${esc(d.value)}</p></details>`:''}
      <div class="od-cluster">
        ${original===null?'':`<button class="btn btn-secondary btn-sm" data-action="edit-blk" ${target}>${conflict?'Открыть мой текст':'Продолжить правку'}</button>`}
        <button class="btn btn-ghost btn-sm" data-action="discard-edit" ${target}>Удалить черновик</button>
      </div>
    </div>`;
  }

  // При конфликте обновляем только спорное поле. Другие локальные правки не трогаем.
  async function compareChapterEdit(ch,button,draft) {
    const {ch:id,i:field}=button.dataset;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),10000);
    let latest;
    try {
      latest=(await API.state(controller.signal)).chapters[id];
    } catch { return false; }
    finally { clearTimeout(timer); }
    if (!button.isConnected) return true;
    if (!latest || latest.story!==ch.story || !draft || draft.field!==field) return false;
    const text=originalText(latest,field);
    if (text===null) return false;
    if (field==='title') ch.title=latest.title;
    else ch.blocks[Number(field)]=latest.blocks[Number(field)];
    S.editing=null;
    S.edit=false;
    if (text===draft.value) {
      chapterDrafts.clear(id,draft);
      rerender('.reader-menu summary',true);
      toast('Этот текст уже сохранён в книге');
    } else {
      rerender('.chapter-recovery [data-action="edit-blk"]',true);
    }
    return true;
  }

  function blockHTML(b, i, s, ch) {
    const key = `${ch.id}:${i}`;
    if (b.t === 'p') {
      if (S.editing === key) {
        return `<div class="blk is-editing">
          <label class="visually-hidden" for="ed">Текст абзаца</label>
          <textarea class="input read-input" id="ed" rows="6">${esc(chapterDrafts.read(ch.id)?.value ?? plain(b.text))}</textarea>
          <div class="blk-tools">
            <button class="btn btn-primary btn-sm" type="button" data-action="save-blk" data-ch="${esc(ch.id)}" data-i="${i}">${icon('i-check')}<span>Сохранить</span></button>
            <button class="btn btn-ghost btn-sm" type="button" data-action="cancel-blk" data-ch="${esc(ch.id)}" data-i="${i}">Отмена</button>
          </div>
        </div>`;
      }
      return `<div class="blk">
        <p class="read">${renderTokens(b.text)}${reference(ch,b.src)}</p>
        ${S.edit && b.note ? `<p class="note">${icon('i-info', 'ico-sm')}<span>${esc(b.note)}</span></p>` : ''}
        <div class="blk-tools">${S.edit && b.edited ? '<span class="edited">Изменено вами</span>' : ''}${S.edit && !S.editing ? `<button class="btn btn-ghost btn-xs" type="button" data-action="edit-blk" data-ch="${esc(ch.id)}" data-i="${i}">${icon('i-edit', 'ico-sm')}<span>Изменить абзац</span></button>` : ''}</div>
      </div>`;
    }
    if (b.t === 'quote') {
      const p = b.by ? S.people[b.by] : null;
      return `<figure class="pull">
        <blockquote><p>«${esc(b.text)}»</p></blockquote>
        <figcaption>
          <span class="pull-by"><span class="pull-name">${esc(p ? p.name : s.narrator)}</span>${b.byNote ? `<span class="pull-note">${esc(b.byNote)}</span>` : ''}</span>
          ${!S.sources[b.src]?.audio ? '' : voiceBtn(`q-${ch.id}-${i}`, b.dur, 'Слушать запись')}
          ${reference(ch,b.src)}
        </figcaption>
      </figure>`;
    }
    if (b.t === 'fig') {
      // Reserve the print before lazy loading so the text and next link stay put.
      const w=Number(b.img.w), h=Number(b.img.h);
      const size=w>0 && h>0 && Number.isFinite(w/h)
        ? `width="${w}" height="${h}" style="--print-width:${w}px;--print-ratio:${w/h}"` : '';
      return `<figure class="photo"><span class="print-mount"><img class="od-media" src="${esc(b.img.src)}" ${size} alt="${esc(b.img.alt)}" loading="lazy"></span><figcaption><span class="cap">${esc(b.caption)}</span>${b.src ? reference(ch,b.src) : ''}${b.credit ? `<span class="credit">${esc(b.credit)}</span>` : ''}</figcaption></figure>`;
    }
    if (b.t === 'slot') {
      if (!S.edit) return '';
      return `<figure class="slot">
        <div class="slot-box">
          <details><summary>${esc(b.caption || 'Место для фотографии')}</summary><p>${esc(b.note)}</p></details>
          <button class="btn btn-secondary btn-sm" type="button" data-action="slot-upload" data-ch="${esc(ch.id)}" data-i="${i}">${icon('i-upload')}<span>Загрузить фото</span></button>
        </div>
        ${b.src ? `<figcaption>${srcChip(b.src)}</figcaption>` : ''}
      </figure>`;
    }
    return '';
  }

  function sampleReader(id,source) {
    const base=source?`#/${source}/sample`:'#/sample';
    const close=source==='guide'?'#/guide/book':source?'#/welcome':'#/library';
    const chapters=window.sampleBook;
    const ch=chapters.find(c=>c.id===id)||chapters[0];
    const index=chapters.indexOf(ch);
    const link=(c,rel='')=>`<a class="word-btn" href="${base}/${c.id}" rel="${rel}" ${c===ch?'aria-current="page"':''}>${rel==='prev'?'← ':''}<span class="next-label">${esc(c.title)}</span>${rel==='next'?' →':''}</a>`;
    return `<div class="page reader"><article class="chapter sample-reader" aria-labelledby="chTitle"><div class="chapter-inner">
      <header class="reader-controls">
        <a class="icon-btn" href="${close}" aria-label="${source?'Закрыть пример':'К оглавлению'}">${icon('i-x')}</a>
        <details class="reader-menu"><summary class="icon-btn" aria-label="Главы">${icon('i-menu')}</summary>
          <nav class="reader-panel">${chapters.map(c=>link(c)).join('')}</nav>
        </details>
      </header>
      ${spreadHTML(null,ch,`<header class="book-title"><small>Вымышленная история · Глава ${ch.id} из ${chapters.length}</small><h1 id="chTitle" tabindex="-1">${esc(ch.title)}</h1></header>`)}
      <footer class="chapter-next">${index?link(chapters[index-1],'prev'):''}
        ${chapters[index+1]?link(chapters[index+1],'next'):
          source==='guide'?'<a class="word-btn" href="#/guide/book">К инструкции →</a>':
          source?'<a class="word-btn" href="#/">Начать свою книгу →</a>':'<a class="word-btn" href="#/library">К оглавлению →</a>'}
      </footer>
    </div></article></div>`;
  }

  function chapterNextHTML(s, ch) {
    const chapters=Memoir.bookChapters(S,Memoir.isPersonal(s));
    const idx=chapters.findIndex(c=>c.id===ch.id);
    const prev=chapters[idx-1], next=chapters[idx+1];
    const link=c=>`#/s/${esc(c.s.id)}/chapter/${esc(c.id)}`;
    return `<footer class="chapter-next">
      ${prev?`<a class="word-btn" rel="prev" href="${link(prev)}"><span aria-hidden="true">←</span> <span class="next-label">${esc(prev.ch.title)}</span></a>`:
        `<a class="word-btn" href="#/library">Оглавление</a>`}
      ${next?`<a class="word-btn" rel="next" href="${link(next)}"><span class="next-label">${esc(next.ch.title)}</span> ${icon('i-arrow-right')}</a>`:
        `<a class="word-btn" href="#/s/${s.id}/talk">${icon('i-mic')} Продолжить рассказ</a>`}
    </footer>`;
  }

  // Keep each source, its caption and edit controls together. Pages grow with the text.
  function spreadHTML(s,ch,title) {
    const units=[{html:title,size:180}, ...ch.blocks.map((b,i)=>({
      html:s?blockHTML(b,i,s,ch):`<div class="blk"><p class="read">${esc(b.text)}</p></div>`,
      size:b.t==='fig'?490:b.t==='slot'?170:b.t==='quote'?220+plain(b.text).length:
        48+plain(b.text||'').length+(b.note?145:0)
    })).filter(unit=>unit.html)];
    if (units.length===1) return title;
    let remaining=units.reduce((sum,u)=>sum+u.size,0);
    const count=s ? 2*Math.min(Math.floor(units.length/2),Math.ceil(remaining/1800)) : 2;
    let cursor=0, html='';
    for (let page=0;page<count;page++) {
      const left=count-page, target=remaining/left;
      let size=0, body='';
      do {
        const unit=units[cursor++];
        body+=unit.html;
        size+=unit.size;
      } while (units.length-cursor>=left && (left===1 || size+units[cursor].size/2<=target));
      remaining-=size;
      if (page%2===0) html+='<div class="book-spread">';
      html+=`<div class="book-leaf">${body}<span class="leaf-number" aria-hidden="true">${page+1}</span></div>`;
      if (page%2) html+='</div>';
    }
    return html;
  }

  // Reflow whole paragraphs and photos without recreating their controls or audio.
  function pageLayout(inner) {
    const spreads=[...inner.querySelectorAll('.book-spread')];
    if (!spreads.length) return ()=>0;
    const leaves=spreads.flatMap(spread=>Array.from(spread.children));
    const blocks=leaves.map(leaf=>Array.from(leaf.children).slice(0,-1));
    const footer=inner.querySelector('.chapter-next');
    const extra=[];
    return function layout() {
      if (!inner.isConnected) return;
      // Restore the balanced layout before measuring a new viewport or font size.
      if (extra.length || leaves.some((leaf,i)=>leaf.firstElementChild!==blocks[i][0] || leaf.childElementCount!==blocks[i].length+1)) {
        leaves.forEach((leaf,i)=>leaf.replaceChildren(...blocks[i],leaf.lastElementChild));
        extra.splice(0).forEach(spread=>spread.remove());
      }
      if (!matchMedia('(min-width:821px)').matches) return leaves.length;
      const pages=leaves.slice();
      const paperHeight=parseFloat(getComputedStyle(leaves[0]).minHeight);
      for (let i=0;i<pages.length;i++) {
        const leaf=pages[i];
        if (leaf.offsetHeight<=paperHeight+.5) continue;
        // A single oversized block remains scrollable rather than being clipped.
        const number=leaf.lastElementChild;
        const bottom=leaf.getBoundingClientRect().top+paperHeight-number.offsetHeight-parseFloat(getComputedStyle(leaf).paddingBottom);
        const content=Array.from(leaf.children).slice(0,-1);
        const split=content.findIndex((el,j)=>j>0 && el.getBoundingClientRect().bottom+parseFloat(getComputedStyle(el).marginBottom)>bottom+.5);
        if (split<0) continue;
        if (!pages[i+1]) {
          const spread=spreads[0].cloneNode(false);
          for (let j=0;j<2;j++) {
            const page=leaf.cloneNode(false);
            const label=number.cloneNode(false);
            label.textContent=pages.length+1;
            page.append(label);
            spread.append(page);
            pages.push(page);
          }
          extra.push(spread);
          footer.before(spread);
        }
        pages[i+1].prepend(...content.slice(split));
      }
      return pages.length;
    };
  }

  // Measure with the same typesetting as the reader. Images keep their proportions
  // without fetching the family's photos when someone opens the contents.
  function chapterLength(s,ch) {
    const template=document.createElement('template');
    const title=`<header class="book-title"><h1>${esc(ch.title)}</h1></header>`;
    template.innerHTML=`<div class="page reader" inert aria-hidden="true">
      <article class="chapter t-${esc(s.type)}"><div class="chapter-inner">
        ${spreadHTML(s,ch,title)}<footer class="chapter-next"></footer>
      </div></article></div>`;
    const probe=template.content.firstElementChild;
    const inner=probe.querySelector('.chapter-inner');
    if (!matchMedia('(min-width:821px)').matches) return inner.querySelectorAll('.book-leaf').length || 2;
    probe.style.cssText='position:fixed;inset:0;overflow:hidden;visibility:hidden;pointer-events:none';
    probe.querySelectorAll('img').forEach(img=>{
      img.removeAttribute('src');
      img.alt='';
    });
    document.body.append(probe);
    try { return pageLayout(inner)() || 2; }
    finally { probe.remove(); }
  }

  // Only preceding chapters affect the first page of the chapter being read.
  function numberBook(chapters, current, folios) {
    let first=1;
    for (const [i,{s,id,ch}] of chapters.entries()) {
      if (id===current) break;
      if (folios?.has(id)) folios.get(id).textContent=first;
      if (i+1<chapters.length) first+=chapterLength(s,ch);
    }
    return first;
  }

  // Only typeset the preview. No route, audio, drafts or reading bookmark changes until release.
  function chapterPreview(hash) {
    const parts=hash.split('/');
    const template=document.createElement('template');
    if(parts[1]==='s') {
      const s=getStory(parts[2]), id=parts[4], ch={...S.chapters[id],id};
      const title=`<header class="book-title"><h1>${esc(ch.title)}</h1></header>`;
      template.innerHTML=`<div class="page reader"><article class="chapter t-${esc(s.type)}"><div class="chapter-inner">
        ${spreadHTML(s,ch,title)}<footer class="chapter-next"></footer></div></article></div>`;
    } else template.innerHTML=sampleReader(parts.at(-1),S.route.sampleSource);
    return template.content.firstElementChild;
  }

  let stopReaderFit;
  function fitReader() {
    stopReaderFit?.();
    stopReaderFit=null;
    const inner=document.querySelector('.reader .chapter:not(.editing-book) .chapter-inner');
    const list=document.querySelector('.index-list');
    if (!inner && !list?.isConnected) return;
    const reflow=inner && pageLayout(inner);
    const story=getStory(S.route.sid);
    function layout() {
      if (list?.isConnected) {
        const folios=new Map(Array.from(list.querySelectorAll('[data-folio]'),el=>[el.dataset.folio,el]));
        for (const personal of [true,false]) numberBook(Memoir.bookChapters(S,personal),null,folios);
      } else if (inner?.isConnected) {
        reflow();
        if (!story) return;
        const chapters=Memoir.bookChapters(S,Memoir.isPersonal(story));
        const first=numberBook(chapters,inner.dataset.chapter);
        inner.querySelectorAll('.leaf-number').forEach((el,i)=>{ el.textContent=first+i; });
      }
    }
    let frame;
    function schedule() {
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(layout);
    }
    window.addEventListener('resize',schedule);
    const turnOff=inner && window.bindChapterTurns(inner,{
      preview:chapterPreview,layout:pageLayout,icon,canAnimate:album.canAnimate,
      go(hash) { delete S.scroll[hash]; location.hash=hash; }
    });
    stopReaderFit=()=>{
      turnOff?.();
      window.removeEventListener('resize',schedule);
      cancelAnimationFrame(frame);
    };
    inner?.querySelectorAll('img').forEach(img=>img.addEventListener('load',schedule,{once:true}));
    document.fonts.ready.then(schedule);
    layout();
  }

  function chapterHTML(s, sub, tabs) {
    if (!s.chapters.length) {
      return `<div class="chapter-layout"><div class="empty-card">
        <span class="empty-ico">${icon('i-book')}</span>
        <h2>Глава появится после разговора</h2>
        <p class="help">Сохраните хотя бы один ответ и нажмите «Собрать главу». Редактор сохранит ваши выражения и свяжет текст с людьми, местами и исходными записями.</p>
        <a class="btn btn-primary" href="#/s/${s.id}/talk">${icon('i-mic')}<span>Перейти к разговору</span></a>
      </div></div>`;
    }
    const chs = s.chapters.map((id) => Object.assign({ id }, S.chapters[id]));
    const ch = chs.find((c) => c.id === sub) || chs[0];
    const n = ch.sources.length;
    const toc = chs.length>1 ? `<details class="reader-group">
      <summary>${icon('i-text')}Главы истории${icon('i-chevron-down')}</summary>
      <nav aria-label="Главы истории">
        ${chs.map(c=>`<a href="#/s/${s.id}/chapter/${c.id}"${c.id===ch.id?' aria-current="page"':''}><span class="reader-index">${c.n}</span><span>${esc(c.title)}</span>${c.id===ch.id?icon('i-check'):''}</a>`).join('')}
      </nav>
    </details>` : '';
    return `<article class="chapter t-${s.type}${S.edit?' editing-book':''}" aria-labelledby="chTitle">
        <div class="chapter-inner" data-chapter="${esc(ch.id)}">
          <header class="reader-controls">
            <a class="icon-btn" href="#/" aria-label="Закрыть книгу" title="На обложку">${icon('i-x')}</a>
            <details class="reader-menu">
              <summary class="icon-btn" aria-label="Меню книги" title="Меню книги">${icon('i-menu')}</summary>
              <div class="reader-panel">
                <a href="#/library">${icon('i-book')}Оглавление</a>
                ${toc}
                ${document.fullscreenEnabled?`<button type="button" data-action="book-fullscreen">${icon('i-expand')}<span>${document.fullscreenElement?'Выйти из полного экрана':'На весь экран'}</span></button>`:''}
                <div class="reader-actions">
                  <button type="button" data-action="toggle-edit" aria-pressed="${S.edit}"${S.editing || chapterDrafts.read(ch.id)?' disabled':''}>${icon(S.edit?'i-check':'i-edit')}${S.edit?'Готово':'Править главу'}</button>
                  ${D.server?`<button type="button" data-action="print-book">${icon('i-book')}Заказать книгу</button>`:''}
                  ${n?`<button type="button" data-action="chapter-sources" data-ch="${esc(ch.id)}">${icon('i-mic')}Источники<span class="reader-count">${n}</span></button>
                  <a href="#/s/${s.id}/discover/cinema/${esc(ch.id)}">${icon('i-star-pomnu')}Прожить главу</a>`:''}
                </div>
                <details class="reader-group">
                  <summary>${icon('i-dots')}Ещё${icon('i-chevron-down')}</summary>
                  <nav aria-label="Разделы истории">
                    ${tabs.filter(([v])=>v!=='chapter').map(([v,ic,label])=>`<a href="#/s/${s.id}/${v}">${icon(ic)}${esc(label)}</a>`).join('')}
                  </nav>
                </details>
              </div>
            </details>
          </header>
          ${draftNotice(ch)}
          ${spreadHTML(s,ch,`<header class="book-title">
            <h1 id="chTitle" tabindex="-1"${S.editing===ch.id+':title'?' class="visually-hidden"':''}>${esc(ch.title)}</h1>
            ${S.editing===ch.id+':title'?`<div class="chapter-rename">
              <label class="folio-label" for="ed">Название главы</label>
              <input class="input" type="text" id="ed" maxlength="100" value="${esc(chapterDrafts.read(ch.id)?.value ?? ch.title)}">
              <div class="blk-tools">
                <button class="btn btn-primary btn-sm" type="button" data-action="save-blk" data-ch="${esc(ch.id)}" data-i="title">Сохранить</button>
                <button class="btn btn-ghost btn-sm" type="button" data-action="cancel-blk" data-ch="${esc(ch.id)}" data-i="title">Отмена</button>
              </div>
            </div>`:S.edit && !S.editing?`<button class="btn btn-ghost btn-sm edit-title" type="button" data-action="edit-blk" data-ch="${esc(ch.id)}" data-i="title">${icon('i-edit','ico-sm')}Изменить название</button>`:''}
          </header>`)}
          ${chapterNextHTML(s, ch)}
        </div>
      </article>`;
  }

  /* ---------- люди / места и события ---------- */
  function emptyArchive(s, title, text, ic) {
    return `<div class="empty-card"><span class="empty-ico">${icon(ic)}</span><h2>${esc(title)}</h2><p class="help">${esc(text)}</p><a class="btn btn-primary" href="#/s/${s.id}/talk">${icon('i-mic')}<span>Перейти к разговору</span></a></div>`;
  }
  function peopleGridHTML(s, people) {
    if (!people.length) return emptyArchive(s, 'Людей пока нет', 'Они появятся, когда вы назовёте кого-то в разговоре. Людей с одинаковыми именами архивист не объединяет сам — спросит.', 'i-users');
    const twin = people.find((p) => p.twin && S.people[p.twin]);
    const notice = twin ? `<div class="notice">${icon('i-info')}<p>В истории два разных человека по имени ${esc(twin.name.split(' ')[0])} — <button class="link-btn" type="button" data-action="person" data-id="${esc(twin.id)}">${esc(twin.name)}</button> и <button class="link-btn" type="button" data-action="person" data-id="${esc(twin.twin)}">${esc(S.people[twin.twin].name)}</button>. Они хранятся отдельно, пока вы не решите иначе.</p></div>` : '';
    const sorted = people.slice().sort((a, b) => Number(!!b.narrator) - Number(!!a.narrator));
    const cards = sorted.map((p) => {
      const n = mentions('p', p.id).length;
      const badges = [p.narrator ? '<span class="pill">Рассказывает</span>' : `<span class="pill">${n} ${plural(n, 'упоминание', 'упоминания', 'упоминаний')}</span>`];
      if (S.fresh.has(p.id)) badges.push('<span class="pill pill-new">Новое</span>');
      if (p.twin && S.people[p.twin]) badges.push('<span class="pill">Есть тёзка</span>');
      return `<li><button class="pcard" type="button" data-action="person" data-id="${esc(p.id)}"><span class="avatar avatar-md t-${s.type}" aria-hidden="true">${esc(initials(p))}</span><span class="pcard-body"><span class="pcard-name">${esc(p.name)}</span><span class="pcard-role">${esc(p.role)}</span><span class="pcard-foot">${badges.join('')}</span></span></button></li>`;
    }).join('');
    return `${notice}<ul class="card-grid" style="list-style:none">${cards}</ul>`;
  }
  function placesGridHTML(s, places) {
    if (!places.length) return emptyArchive(s, 'Мест пока нет', 'Они появятся, когда в рассказе прозвучат город, улица или дом.', 'i-pin');
    return `<ul class="card-grid" style="list-style:none">${places.map((pl) => {
      const n = mentions('l', pl.id).length;
      const media = pl.photo
        ? `<img class="od-media od-media-cover" style="--od-ratio:3/2" src="${esc(pl.photo.src)}" width="${pl.photo.w}" height="${pl.photo.h}" alt="" loading="lazy">`
        : `<span class="plcard-ph">${icon('i-pin', 'ico-lg')}</span>`;
      return `<li><button class="plcard t-${s.type}" type="button" data-action="place" data-id="${esc(pl.id)}">${media}<span class="plcard-body"><span class="pcard-name">${esc(pl.name)}</span><span class="pcard-role">${esc(pl.role)}</span><span class="pcard-foot"><span class="pill">${n} ${plural(n, 'упоминание', 'упоминания', 'упоминаний')}</span>${S.fresh.has(pl.id) ? '<span class="pill pill-new">Новое</span>' : ''}</span></span></button></li>`;
    }).join('')}</ul>`;
  }
  function tlItemHTML(s, e) {
    const pl = e.place && S.places[e.place];
    const who = arr(e.people).filter((id) => S.people[id]).map((id) => whoBtn(s, id)).join('');
    const approx = e.approx && e.sort;
    return `<li class="tl-item${approx ? ' is-approx' : ''}">
      <div class="tl-date"><span class="tl-when od-nowrap">${esc(approxDate(e))}</span>${approx ? '<span class="approx">примерно</span>' : ''}${e.dateNote ? `<span class="help">${esc(e.dateNote)}</span>` : ''}${S.fresh.has(e.id) ? '<span class="pill pill-new">Новое</span>' : ''}</div>
      <h4 class="tl-title">${esc(e.title)}</h4>
      ${pl || who ? `<div class="tl-meta">${pl ? placeBtn(s, e.place) : ''}${who}</div>` : ''}
      ${arr(e.src).length ? `<div class="od-cluster">${e.src.map((id) => srcChip(id)).join('')}</div>` : ''}
    </li>`;
  }
  function timelineHTML(s, evs) {
    if (!evs.length) return emptyArchive(s, 'Событий пока нет', 'Агент добавит их, когда в рассказе появятся даты — даже приблизительные, вроде «когда выкопали картошку».', 'i-calendar');
    const groups = [];
    evs.forEach((e) => {
      const y = e.sort ? String(Math.floor(e.sort)) : 'Без точной даты';
      let g = groups.find((x) => x.y === y);
      if (!g) { g = { y, items: [] }; groups.push(g); }
      g.items.push(e);
    });
    return `<ol class="timeline">${groups.map((g) => `<li class="tl-year"><h3>${esc(g.y)}</h3><ol class="tl-items">${g.items.map((e) => tlItemHTML(s, e)).join('')}</ol></li>`).join('')}</ol>`;
  }
  function archiveHTML(s, sub) {
    const T = typeOf(s);
    const people = storyPeople(s.id);
    const places = storyPlaces(s.id);
    const evs = storyEvents(s.id);
    const vPeople = ['people', 'Люди', people.length];
    const vPlaces = ['places', 'Места', places.length];
    const views = T.primary === 'places' ? [vPlaces, vPeople] : [vPeople, vPlaces];
    views.push(['timeline', 'Хронология', evs.length]);
    const view = views.some((v) => v[0] === sub) ? sub : views[0][0];
    const nav = `<nav class="od-cluster" aria-label="Что показать">${views.map(([v, l, n]) => `<a class="chip" href="#/s/${s.id}/archive/${v}"${v === view ? ' aria-current="page"' : ''}><span>${l}</span><span class="n">${n}</span></a>`).join('')}</nav>`;
    let body;
    if (view === 'people') body = peopleGridHTML(s, people);
    else if (view === 'places') body = placesGridHTML(s, places);
    else body = timelineHTML(s, evs);
    return `<div class="archive">${nav}${body}</div>`;
  }

  /* ---------- панели: человек, место, исходный ответ ---------- */
  function excerpt(text, ent) {
    const stems = [].concat(ent.stem || ent.name.split(/\s+/).filter((w) => /^[А-ЯЁ]/.test(w)).slice(0, 1));
    const sentences = text.match(/[^.!?…]+[.!?…»]*/g) || [text];
    const hit = sentences.find((sen) => stems.some((st) => sen.toLowerCase().includes(String(st).toLowerCase())));
    return (hit || text).trim();
  }
  function mentionItem(x, ent, number) {
    return `<li class="sec-item">
      <span class="meta">${number ? `<b class="source-number">${number}</b>` : ''}Сессия ${x.session} · ${esc(x.date)} · ответ ${x.n}</span>
      <p class="od-clamp-3">${esc(ent ? excerpt(x.text, ent) : x.text)}</p>
      <div class="od-cluster">${!x.audio ? '' : voiceBtn(`m-${x.id}`, x.dur, 'Слушать')}<button class="btn btn-ghost btn-xs" type="button" data-action="source" data-src="${esc(x.id)}">Открыть ответ</button></div>
    </li>`;
  }
  function eventsList(evs) {
    return evs.length
      ? `<ul class="sec-list">${evs.map((e) => `<li class="sec-item"><span class="meta">${esc(approxDate(e))}${e.approx && e.sort ? ' · примерно' : ''}</span><p><strong>${esc(e.title)}</strong></p></li>`).join('')}</ul>`
      : '<p class="help">Событий пока нет.</p>';
  }
  function personHTML(id, editIdx) {
    const p = S.people[id];
    const s = getStory(p.story);
    const srcs = mentions('p', id);
    const evs = storyEvents(s.id).filter((e) => arr(e.people).includes(id));
    const people=storyPeople(s.id), names=Memoir.treeNames(people,initials);
    const twin = names.has(p.twin) && S.people[p.twin];
    const links = Memoir.connections(people,id).map(({other:to,link:l,index:i,incoming}) => {
      const name=names.get(to.id);
      const jump=`<button type="button" class="link-btn relative-name" data-action="person" data-id="${esc(to.id)}" aria-label="Открыть карточку — ${esc(name.aria)}">${esc(name.name)} ${icon('i-chevron-right','ico-sm')}</button>`;
      const source=l.src && S.sources[l.src]?.story===s.id;
      if (incoming) {
        return `<li class="link-row"><div>${jump}</div>
          <span class="help">В карточке «${esc(name.name)}» указано</span>
          <span class="link-label">${esc(l.label)}</span>
          ${source?srcChip(l.src):''}</li>`;
      }
      if (editIdx === i) {
        return `<li class="link-row">
          <label class="field-label" for="linkEdit">Связь с человеком «${esc(name.name)}»</label>
          <input class="input" id="linkEdit" maxlength="250" type="text" value="${esc(l.label)}">
          <div class="od-cluster">
            <button class="btn btn-primary btn-sm" type="button" data-action="save-link" data-id="${esc(id)}" data-i="${i}">${icon('i-check')}<span>Сохранить</span></button>
            <button class="btn btn-ghost btn-sm" type="button" data-action="person" data-id="${esc(id)}">Отмена</button>
          </div>
        </li>`;
      }
      const basis = l.edited ? 'Исправлено вами' : (source ? `Основание: ${srcLabel(l.src).toLowerCase()}` : 'Источник не указан');
      return `<li class="link-row">
        <div>${jump}</div>
        <div class="od-row" style="--od-gap:8px">
          <span class="od-field od-fill"><span class="link-label">${esc(l.label)}</span><span class="help">${esc(basis)}</span></span>
          ${source ? `<button class="icon-btn" type="button" data-action="source" data-src="${esc(l.src)}" aria-label="Открыть источник: ${esc(srcLabel(l.src))}">${icon('i-mic')}</button>` : ''}
          <button class="btn btn-ghost btn-xs" type="button" data-action="edit-link" data-id="${esc(id)}" data-i="${i}">Исправить</button>
        </div>
      </li>`;
    }).join('');
    return `
      <div class="ent-head"><span class="avatar avatar-lg t-${s.type}" aria-hidden="true">${esc(names.get(id).badge)}</span><div class="od-field" style="--od-gap:4px"><h3>${esc(names.get(id).name)}</h3><p>${esc(p.role)}</p></div></div>
      ${p.full && p.full !== p.name ? `<p class="help">Полное имя: ${esc(p.full)}</p>` : ''}
      ${arr(p.aka).length ? `<div class="od-cluster"><span class="help">Также называют:</span>${p.aka.map((a) => `<span class="pill">${esc(a)}</span>`).join('')}</div>` : ''}
      ${p.note ? `<p>${esc(p.note)}</p>` : ''}
      ${twin ? `<div class="notice">${icon('i-info')}<p>В истории есть ещё один человек с этим именем — <button class="link-btn" type="button" data-action="person" data-id="${esc(p.twin)}">${esc(names.get(p.twin).name)}</button>. Они хранятся отдельно: так подтверждено в разговоре.</p></div>` : ''}
      <section><h4>Связи</h4>${links ? `<ul style="list-style:none">${links}</ul>` : '<p class="help">Связи появятся, когда о человеке расскажут подробнее.</p>'}</section>
      <section><h4>События · ${evs.length}</h4>${eventsList(evs)}</section>
      <section><h4>${p.narrator ? 'Все ответы этой истории' : 'Упоминания'} · ${srcs.length}</h4>${srcs.length ? `<ul class="sec-list">${srcs.map((x) => mentionItem(x, p.narrator ? null : p)).join('')}</ul>` : '<p class="help">Упоминаний пока нет.</p>'}</section>`;
  }
  function placeHTML(id) {
    const pl = S.places[id];
    const s = getStory(pl.story);
    const srcs = mentions('l', id);
    const evs = storyEvents(s.id).filter((e) => e.place === id);
    return `
      ${pl.photo ? `<figure class="sheet-photo" style="margin:0"><img class="od-media" src="${esc(pl.photo.src)}" width="${pl.photo.w}" height="${pl.photo.h}" alt="${esc(pl.photo.alt)}"><figcaption class="credit" style="margin-top:8px">${esc(pl.photo.credit)}</figcaption></figure>` : ''}
      <div class="ent-head">${pl.photo ? '' : `<span class="avatar avatar-lg avatar-place t-${s.type}" aria-hidden="true">${icon('i-pin', 'ico-lg')}</span>`}<div class="od-field" style="--od-gap:4px"><h3>${esc(pl.name)}</h3><p>${esc(pl.role)}</p></div></div>
      ${pl.note ? `<p>${esc(pl.note)}</p>` : ''}
      <section><h4>События · ${evs.length}</h4>${eventsList(evs)}</section>
      <section><h4>Упоминания · ${srcs.length}</h4>${srcs.length ? `<ul class="sec-list">${srcs.map((x) => mentionItem(x, pl)).join('')}</ul>` : '<p class="help">Упоминаний пока нет.</p>'}</section>`;
  }
  function sourceHTML(id, frag) {
    const x = S.sources[id];
    const s = getStory(x.story);
    let text = esc(x.text);
    if (frag) {
      const f = esc(frag);
      const i = text.indexOf(f);
      if (i >= 0) text = `${text.slice(0, i)}<mark>${f}</mark>${text.slice(i + f.length)}`;
    }
    const ppl = arr(x.people).filter((pid) => S.people[pid]);
    const pls = arr(x.places).filter((pid) => S.places[pid]);
    const inCh = s.chapters.filter((cid) => S.chapters[cid].sources.includes(id));
    return `
      <p class="eyebrow">Сессия ${x.session} · ${esc(x.date)} · ответ ${x.n}</p>
      <div class="src-q"><span class="label">${x.prompts?.length?'Вопросы по ходу записи':'Вопрос'}</span><p>${esc(x.q)}</p>${arr(x.prompts).map(q=>`<p>${esc(q)}</p>`).join('')}</div>
      ${!x.audio ? '<p class="help">Для этого ответа нет аудиозаписи.</p>' : `<div class="player">${voiceBtn(`s-${id}`, x.dur, 'Оригинальная запись')}${audioCopy(x)}</div>
        <div id="source-audio-error" hidden>
          <p class="help" role="status">Не удалось загрузить запись. Расшифровку можно прочитать ниже.</p>
          <button type="button" class="btn btn-secondary btn-sm" data-action="retry-voice">Повторить воспроизведение</button>
        </div>`}
      ${x.photo ? `<figure style="margin:0"><img class="od-media" style="border-radius:12px" src="${esc(x.photo.src)}" width="${x.photo.w}" height="${x.photo.h}" alt="Фото, приложенное к ответу"></figure>` : ''}
      <div class="src-text"><span class="label">Расшифровка${x.edited ? ' · исправлена вами' : ''}</span><p class="read">${text}</p></div>
      ${x.correction ? `<p class="note">${icon('i-info', 'ico-sm')}<span>${esc(x.correction)}</span></p>` : ''}
      ${ppl.length || pls.length ? `<section><h4>Кто и что упоминается</h4><div class="od-cluster">${ppl.map((pid) => whoBtn(s, pid)).join('')}${pls.map((pid) => placeBtn(s, pid)).join('')}</div></section>` : ''}
      ${inCh.length ? `<section><h4>Где используется</h4><div class="od-cluster">${inCh.map((cid) => `<a class="btn btn-secondary btn-sm btn-wrap" href="#/s/${s.id}/chapter/${cid}">${icon('i-book')}<span>Глава ${S.chapters[cid].n}. ${esc(S.chapters[cid].title)}</span></a>`).join('')}</div></section>` : ''}`;
  }

  function rememberFocus() {
    const a = document.activeElement;
    if (a && a !== document.body && !a.closest('dialog')) S.lastFocus = a;
  }
  function openSheet(title, html) {
    stopVoice();
    closePopover();
    const d = $('#sheet');
    $('#sheetTitle').textContent = title;
    $('#sheetBody').innerHTML = html;
    $('#sheetBody').scrollTop = 0;
    if (!d.open) { rememberFocus(); d.showModal(); }
    moveToasts();
    $('#sheetTitle').focus();
  }

  /* ---------- поповер упоминания ---------- */
  let popAnchor = null;
  function closePopover(restore) {
    const pop = $('#popover');
    if (pop.hidden) return;
    pop.hidden = true;
    pop.innerHTML = '';
    if (popAnchor) {
      popAnchor.setAttribute('aria-expanded', 'false');
      if (restore && document.contains(popAnchor)) popAnchor.focus();
    }
    popAnchor = null;
  }
  function openPopover(btn) {
    if (popAnchor === btn) { closePopover(true); return; }
    closePopover();
    const k = btn.dataset.kind;
    const id = btn.dataset.id;
    const e = k === 'p' ? S.people[id] : S.places[id];
    if (!e) return;
    const s = getStory(e.story);
    const n = mentions(k, id).length;
    const pop = $('#popover');
    pop.className = `popover t-${s.type}`;
    pop.innerHTML = `
      <div class="od-row" style="--od-gap:12px">
        ${k === 'p' ? `<span class="avatar t-${s.type}" aria-hidden="true">${esc(initials(e))}</span>` : `<span class="avatar avatar-place t-${s.type}" aria-hidden="true">${icon('i-pin', 'ico-sm')}</span>`}
        <div class="od-field od-fill"><span class="pop-name" id="popName">${esc(e.name)}</span><span class="help">${esc(e.role)}</span></div>
        <button class="icon-btn" type="button" data-action="close-pop" aria-label="Закрыть">${icon('i-x')}</button>
      </div>
      <p class="help">${k === 'p' && e.narrator ? 'Рассказывает эту историю' : `Упоминается в ${n} ${plural(n, 'ответе', 'ответах', 'ответах')}`}</p>
      <button class="btn btn-secondary btn-sm btn-block" type="button" data-action="${k === 'p' ? 'person' : 'place'}" data-id="${esc(id)}"><span>Открыть карточку</span>${icon('i-arrow-right', 'ico-sm')}</button>`;
    pop.hidden = false;
    const mobile = window.innerWidth < 768;
    pop.classList.toggle('as-sheet', mobile);
    if (mobile) {
      pop.style.left = '';
      pop.style.top = '';
    } else {
      const r = btn.getBoundingClientRect();
      const w = pop.offsetWidth;
      const h = pop.offsetHeight;
      const left = Math.min(Math.max(16, r.left), window.innerWidth - w - 16);
      let top = r.bottom + 8;
      if (top + h > window.innerHeight - 16) top = Math.max(16, r.top - h - 8);
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    }
    btn.setAttribute('aria-expanded', 'true');
    popAnchor = btn;
    const go = $(`[data-action="${k === 'p' ? 'person' : 'place'}"]`, pop);
    if (go) go.focus({ preventScroll: true });
  }

  /* ---------- воспроизведение оригинальной записи ---------- */
  const V = {btn: null, audio: null, timer: null};
  function stopVoice() {
    clearTimeout(V.timer);
    if (V.audio) {
      V.audio.onended = V.audio.onerror = V.audio.ontimeupdate = null;
      V.audio.onplaying = V.audio.onwaiting = null;
      V.audio.pause();
      V.audio.removeAttribute('src');
      V.audio.load();
    }
    if (V.btn) {
      V.btn.setAttribute('aria-pressed', 'false');
      const pp = $('.pp', V.btn); if (pp) pp.innerHTML = icon('i-play', 'ico-sm');
      const bar = $('.voice-track i', V.btn); if (bar) bar.style.transform = 'scaleX(0)';
      const d = $('.v-dur', V.btn); if (d) d.textContent = V.btn.dataset.dur;
    }
    V.btn = V.audio = null;
  }
  function toggleVoice(btn) {
    if (V.btn === btn) { stopVoice(); return; }
    document.querySelectorAll('audio').forEach(a=>a.pause());
    stopVoice(); stopSpeak();
    const key = btn.dataset.key;
    let url;
    if (key === 'draft') {
      const t = getStory(S.route.sid)?.talk;
      url = t?.blobUrl || t?.audio;
    } else if (key.startsWith('q-')) {
      const cut = key.lastIndexOf('-');
      const block = S.chapters[key.slice(2, cut)]?.blocks[Number(key.slice(cut + 1))];
      url = S.sources[block?.src]?.audio;
    } else { url = S.sources[key.replace(/^(turn|m|s)-/, '')]?.audio; }
    if (!url) { toast('У этого ответа нет аудиофайла'); return; }
    const notice = key.startsWith('s-') ? $('#source-audio-error') : null;
    if (notice) notice.hidden = true;
    const audio = new Audio(url);
    V.audio = audio; V.btn = btn;
    btn.setAttribute('aria-pressed', 'true');
    $('.pp', btn).innerHTML = icon('i-pause', 'ico-sm');
    audio.ontimeupdate = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : parseDur(btn.dataset.dur);
      const bar = $('.voice-track i', btn); if (bar) bar.style.transform = `scaleX(${duration ? Math.min(1, audio.currentTime / duration) : 0})`;
      const label = $('.v-dur', btn); if (label) label.textContent = `${fmtTime(audio.currentTime)} / ${fmtTime(duration)}`;
    };
    const failed = () => {
      if (V.audio !== audio) return;
      stopVoice();
      if (notice) notice.hidden = false;
      else toast('Не получилось воспроизвести запись');
    };
    const wait = () => {
      clearTimeout(V.timer);
      V.timer = setTimeout(failed, 15000);
    };
    audio.onwaiting = wait;
    audio.onplaying = () => clearTimeout(V.timer);
    wait();
    audio.onended = () => { if (V.audio === audio) stopVoice(); };
    audio.onerror = failed;
    audio.play().catch(failed);
  }

  /* Голосовое чтение доступно только в «Семейном кино». */
  let narration = null;
  function setSpeakBtn(on) {
    const reader = $('#p-say');
    if (reader) {
      reader.textContent = on ? 'Остановить чтение' : 'Прочитать вслух';
      reader.setAttribute('aria-pressed', String(on));
    }
  }
  function stopSpeak() {
    const task = narration;
    narration = null;
    if (!task) return;
    task.controller.abort();
    if (task.audio) task.audio.pause();
    if (task.url) URL.revokeObjectURL(task.url);
    if (task.local) window.speechSynthesis?.cancel();
    setSpeakBtn(false);
  }
  async function speak(text) {
    if (narration) { stopSpeak(); return; }
    if (!text) return;
    if (getStory(S.route.sid)?.talk.rec === 'recording') { toast('Сначала остановите запись'); return; }
    stopVoice();
    document.querySelectorAll('audio').forEach(a=>a.pause());
    const task = {controller:new AbortController()};
    narration = task;
    setSpeakBtn(true);
    const done = () => { if (narration === task) stopSpeak(); };
    const fallback = () => {
      if (narration !== task || task.local) return;
      task.local = true;
      task.audio?.pause();
      const synth = window.speechSynthesis;
      if (!synth || !window.SpeechSynthesisUtterance) { done(); toast('Озвучка недоступна'); return; }
      toast('Используем голос браузера');
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ru-RU'; u.rate = 0.95;
      const ru = synth.getVoices().find(v => /^ru/i.test(v.lang)); if (ru) u.voice = ru;
      u.onend = done;
      u.onerror = () => { if (narration === task) {done();toast('Голос браузера недоступен');} };
      synth.speak(u);
    };
    if (!D.server || voiceHealth?.tts_available === false || text.length>5000) { fallback(); return; }
    try {
      const blob = await API.narrate(text, task.controller.signal);
      if (task !== narration) return;
      task.url = URL.createObjectURL(blob);
      task.audio = new Audio(task.url);
      task.audio.onerror = fallback;
      task.audio.onended = done;
      await task.audio.play();
    } catch (_) { fallback(); }
  }

  /* ---------- запись и обработка ответа ---------- */
  function clearRecTimers() {
    clearInterval(S.timers.rec);
    clearInterval(S.timers.levels);
    clearTimeout(S.timers.proc);
  }
  function redrawTalk(s, focus) {
    if (parseRoute().sid === s.id && parseRoute().view === 'talk') rerender(focus);
  }
  function mergeStory(s, incoming) {
    Object.assign(s, incoming);
    s.talk.session = incoming.interview?.session || s.talk.session;
    s.talk.turns = clone(incoming.interview?.turns || []);
  }
  async function persistDraft(s) {
    const t = s.talk;
    try {
      await PomnuVoice.draft('put', s.id, {session: t.session, blob: t.blob, audio: t.audio, dur: t.dur,
        draft: t.draft, original: t.original, typedDraft: t.typedDraft, photo: t.photo, pendingPhoto: t.pendingPhoto,
        removedPhoto: !!s.interview?.photo && !t.photo,
        saveKey: t.saveKey, pendingAnswer: t.pendingAnswer, mode: t.rec, sessionChanged:t.sessionChanged,
        prompts: t.prompts, canTranscribe: t.canTranscribe, error: t.error});
      t.localSaved = true;
    } catch (_) { t.localSaved = false; }
  }
  async function discardDraft(s) {
    const t = s.talk;
    clearPreview(t);
    if (t.blobUrl) URL.revokeObjectURL(t.blobUrl);
    Object.assign(t, {blob: null, blobUrl: null, audio: null, draft: '', original: '', typedDraft: '',
      saveKey: null, pendingAnswer: null, sessionChanged:false, localSaved: false, canTranscribe: false, saveError: '', error: ''});
    try { await PomnuVoice.draft('delete', s.id); } catch (_) { toast('Не удалось удалить локальный черновик'); }
  }
  function clearPreview(t, keepPrompts=false) {
    t.listener?.close();
    Object.assign(t,{listener:null,cue:null,liveQuestion:'',liveText:''});
    if (!keepPrompts) t.prompts=[];
  }
  async function startRec(s) {
    if (!D.server) { toast('Запустите Python-сервер по README'); return; }
    if (locked(s.talk) || s.talk.typedDraft?.trim()) return;
    stopSpeak(); stopVoice();
    const t = s.talk;
    clearPreview(t);
    t.liveStatus = '';
    if (liveStt && currentQuestion(s)?.topic!=='intro') {
      t.listener=Memoir.listen(text=>API.cue(s.id,text,(t.liveQuestion || currentQuestion(s)?.text || '').slice(0,500)), cue=>{
        if (t.rec!=='recording' || S.route.sid!==s.id || S.route.view!=='talk') return;
        t.cue=cue;
        album.refreshTotals(s);
        if (cue.question && cue.question!==t.liveQuestion) {
          t.liveQuestion=cue.question;
          t.prompts.push(cue.question);
          $('#qText').textContent=cue.question;
        }
      });
    }
    const opening = new AbortController();
    t.opening = opening;
    t.rec = 'starting'; redrawTalk(s, '#recorder');
    try {
      await PomnuVoice.start(level => {
        if (S.route.sid !== s.id) return;
        $$('#levels i').forEach(b => { b.style.transform = `scaleY(${Math.max(0.08, level)})`; });
      }, () => { if (t.rec === 'recording') { toast('Пять минут записаны — обрабатываем ответ'); stopRec(s); } }, error => {
        clearRecTimers(); clearPreview(t); t.rec = 'idle'; redrawTalk(s); toast(error.message);
      }, !liveStt ? null : {
        url: API.liveUrl(s.id),
        onTranscript(message) {
          t.liveText = [message.final, message.partial].filter(Boolean).join(' ');
          if (t.rec==='recording') t.listener?.receive(t.liveText);
          if (parseRoute().sid === s.id && $('#liveTranscript')) {
            const box=$('#transcript');
            const nearEnd=box.scrollHeight-box.scrollTop-box.clientHeight<44;
            $('#liveTranscript').textContent=t.liveText || 'Слушаю…';
            if (nearEnd) box.scrollTop=box.scrollHeight;
          }
        },
        onStatus(message) {
          t.liveStatus = message;
          if (parseRoute().sid === s.id && $('#liveStatus')) $('#liveStatus').textContent = message;
        }
      }, opening.signal);
      t.opening = null;
      t.rec = 'recording'; t.recStart = performance.now();
      if (parseRoute().sid !== s.id || parseRoute().view !== 'talk') { await cancelRec(s); return; }
      redrawTalk(s, '[data-action="rec-stop"]');
      S.timers.rec = setInterval(() => {
        if (S.route.sid === s.id && $('#recTimer')) $('#recTimer').textContent = fmtTime((performance.now() - t.recStart) / 1000);
      }, 250);
      announce('Идёт запись. Нажмите «Остановить запись», когда закончите.');
    } catch (e) {
      if (opening.signal.aborted) return;
      t.opening = null;
      clearPreview(t); t.rec = 'idle'; redrawTalk(s);
      toast(e.name === 'NotAllowedError' ? 'Нет доступа к микрофону. Разрешите его в браузере или ответьте текстом.' : e.message);
    }
  }
  async function cancelRec(s) {
    clearRecTimers(); clearPreview(s.talk);
    if (s.talk.opening) { s.talk.opening.abort(); s.talk.opening=null; }
    else await PomnuVoice.cancel();
    s.talk.rec = 'idle'; redrawTalk(s, '[data-action="rec-start"]');
  }
  async function finishTranscript(s) {
    const t=s.talk;
    if (!t.sessionChanged && t.draft.trim() && voiceHealth && !voiceHealth.stt_mock) {
      await saveAnswer(s);
    } else {
      clearPreview(t,true); await persistDraft(s); redrawTalk(s,'#draft');
      announce(t.original?'Проверьте расшифровку и сохраните ответ.':'Запись сохранена. Введите текст вручную.');
    }
  }
  async function procTick(s) {
    const t = s.talk;
    t.rec = 'processing'; t.error = ''; redrawTalk(s, '#recorder');
    try {
      const result = t.audio ? await API.retryTranscribe(s.id, t.audio) : await API.transcribe(s.id, t.blob);
      t.audio = result.audio;
      if (result.dur) t.dur = parseDur(result.dur);
      t.original = result.text; t.draft = result.text; t.rec = 'review';
      await finishTranscript(s);
    } catch (e) {
      if (e.data?.audio) t.audio = e.data.audio;
      if (e.data?.dur && e.data.audio===t.audio) {
        t.dur = parseDur(e.data.dur);
        t.canTranscribe = true;
      }
      clearPreview(t,true); t.error = e.message || 'Проверьте соединение и попробуйте снова'; t.rec = 'error';
      await persistDraft(s); redrawTalk(s, '[data-action="rec-retry"]');
    }
  }
  async function acceptRecording(s, blob, duration, live = null) {
    const t = s.talk;
    if (t.blobUrl) URL.revokeObjectURL(t.blobUrl);
    Object.assign(t, {blob, blobUrl: URL.createObjectURL(blob), audio: null, dur: duration,
      original: '', draft: '', saveKey: null, pendingAnswer: null, canTranscribe:false, saveError: ''});
    await persistDraft(s);
    if (!t.localSaved) toast('Не удалось сохранить черновик на устройстве. Не закрывайте вкладку до отправки.');
    live = await live;
    if (live?.text && live?.audio) {
      t.audio = live.audio; t.original = live.text; t.draft = live.text; t.rec = 'review';
      if (live.dur) t.dur = parseDur(live.dur);
      await finishTranscript(s);
    } else await procTick(s);
  }
  async function stopRec(s) {
    const t = s.talk;
    if (t.rec !== 'recording') return;
    clearRecTimers(); t.listener?.close(); t.rec = 'stopping'; redrawTalk(s, '#recorder');
    try { const {blob, duration, live} = await PomnuVoice.stop(); await acceptRecording(s, blob, duration, live); }
    catch (e) { clearPreview(t); t.rec = 'idle'; redrawTalk(s); toast(e.message); }
  }
  async function retryRec(s) {
    if (s.talk.rec === 'error') await procTick(s);
  }
  const sessionNotice='Предыдущий разговор завершён. Проверьте вопрос и сохраните ответ в новую главу, если он подходит.';
  async function saveAnswer(s, typedText) {
    const t = s.talk;
    if (!['typing', 'review'].includes(t.rec)) return;
    const typed = typeof typedText === 'string';
    const text = (typed ? typedText : t.draft).trim();
    if (!text) { toast('Введите текст ответа'); $('#draft')?.focus(); return; }
    const previous = t.rec;
    t.draft = typed ? t.draft : text;
    t.typedDraft = typed ? text : t.typedDraft;
    // Повтор после неизвестного результата использует тот же снимок и ключ.
    t.saveKey ||= crypto.randomUUID();
    t.pendingAnswer ||= {session:t.session, text, typed, edited: !typed && text !== t.original,
      audio: typed ? null : t.audio, dur: typed ? '0:00' : fmtTime(t.dur), photo: t.photo,
      ...(!typed && t.prompts?.length ? {prompts:t.prompts} : {})};
    t.rec = 'saving'; stopSpeak(); stopVoice();
    await persistDraft(s); redrawTalk(s, '#recorder');
    try {
      const result = await API.answer(s.id, t.pendingAnswer, t.saveKey);
      const before={people:album.total(s,'people'), places:album.total(s,'places')};
      S.sources[result.sourceId] = result.source;
      Object.assign(S.people, result.added.people, result.updatedPeople); Object.assign(S.places, result.added.places);
      for (const ev of result.added.events) { if (!S.events.some(x => x.id === ev.id)) S.events.push(ev); }
      Object.keys(result.added.people).forEach(id => S.fresh.add(id));
      Object.keys(result.added.places).forEach(id => S.fresh.add(id));
      mergeStory(s, result.story);
      await discardDraft(s); t.photo = s.interview?.photo || null; t.photoQ = null; t.rec = 'idle';
      redrawTalk(s, '#qText');
      album.refreshTotals(s,before);
      announce('Ответ сохранён');
    } catch (e) {
      if (e.status===409 && e.data?.currentSession) {
        // Сервер отклонил ответ до записи. Новая сессия требует отдельного подтверждения.
        try {
          const snapshot=await API.state();
          const latest=snapshot.stories.find(item=>item.id===s.id);
          if (latest?.interview?.session>t.session) {
            for (const key of ['sources','people','places','chapters']) {
              for (const [id,item] of Object.entries(snapshot[key])) {
                if (item.story===s.id) S[key][id]=item;
              }
            }
            S.events=S.events.filter(x=>x.story!==s.id).concat(snapshot.events.filter(x=>x.story===s.id));
            mergeStory(s,latest);
            clearPreview(t);
            Object.assign(t,{rec:previous,pendingAnswer:null,saveKey:null,sessionChanged:true,saveError:sessionNotice});
            await persistDraft(s);
            await loadQuestion(s);
            redrawTalk(s,typed?'#typed':'#draft');
            return;
          }
        } catch { /* При обрыве связи повторяем только прежний запрос. */ }
      }
      if (e.data?.sourceId) {
        // Источник уже сохранён, но один из агентов не ответил: повторять ответ нельзя.
        try {
          const state = await API.state();
          Object.assign(S.sources, state.sources); Object.assign(S.people, state.people); Object.assign(S.places, state.places);
          S.events = state.events;
          const updated = state.stories.find(x => x.id === s.id); if (updated) mergeStory(s, updated);
          await discardDraft(s); t.photo = s.interview?.photo || null; t.rec = 'idle';
          toast('Ответ сохранён, но обработка агентами не завершилась. Проверьте материалы перед продолжением.');
          await loadQuestion(s, true);
          return;
        } catch (_) { /* Локальный черновик остаётся до успешной сверки. */ }
      }
      clearPreview(t); t.rec = previous;
      t.saveError = e.data?.sourceId ? 'Ответ уже на сервере. Повторите для сверки состояния.' : 'Сохранение не подтверждено.';
      redrawTalk(s, typed ? '#typed' : '#draft');
    }
  }
  async function skipQuestion(s, declined) {
    const t = s.talk;
    if (locked(t) || t.typedDraft?.trim() || !currentQuestion(s)) return;
    stopSpeak(); t.rec = 'skipping'; redrawTalk(s, '#recorder');
    try {
      const result = await API.skip(s.id, declined);
      mergeStory(s, result.story); await discardDraft(s);
      t.photo = s.interview?.photo || null; t.rec = 'idle'; redrawTalk(s, '#qText');
      toast(declined ? 'Хорошо, к этой теме больше не вернусь' : 'Вопрос отложен — тема осталась в списке');
    } catch (e) { t.rec = 'idle'; redrawTalk(s); toast(e.message); }
  }
  async function loadQuestion(s, force = false) {
    if (!D.server || s.talk.rec==='assembling' || s.talk.loadingQuestion || (!force && currentQuestion(s))) return;
    s.talk.loadingQuestion = true; redrawTalk(s);
    try { const q = await API.question(s.id); s.interview ||= {}; s.interview.question = q; }
    catch (_) { toast('Не удалось получить вопрос. Нажмите «Получить вопрос» для повтора.'); }
    finally { s.talk.loadingQuestion = false; redrawTalk(s,'#qText'); }
  }

  async function resolveClarify(s, id, v) {
    if (D.server) {
      if (s.sendingClarify || locked(s.talk)) return;
      s.sendingClarify = true;
      try {
        const result = await API.clarify(s.id, id, v);
        mergeStory(s, result.story);
        Object.assign(S.people, result.people);
        Object.assign(S.places, result.places);
        if (S.route.sid === s.id) {
          rerender();
          if ($('#sheet').open) openSheet('Материалы',materialsHTML(s));
        }
        toast('Уточнение сохранено');
      } catch (err) { toast(err.message); }
      finally { s.sendingClarify = false; }
      return;
    }
    const c = s.clarify.find((x) => x.id === id);
    if (!c) return;
    c.resolved = v;
    const ap = c.apply && c.apply[v];
    if (ap) {
      if (ap.role) { const pid = rid(s, ap.role[0]); if (S.people[pid]) S.people[pid].role = ap.role[1]; }
      if (ap.links) {
        ap.links.forEach(([a, b, label]) => {
          const pa = rid(s, a);
          const pb = rid(s, b);
          if (S.people[pa] && S.people[pb]) S.people[pa].links.push({ to: pb, label, src: c.src });
        });
      }
      if (ap.note) { const pid = rid(s, ap.note[0]); if (S.places[pid]) S.places[pid].note = ap.note[1]; }
    }
    rerender('#mc');
    toast(v === 'yes' ? c.yesMsg : c.noMsg);
  }

  /* ---------- сборка главы ---------- */
  function autoLink(x) {
    const text = x.text;
    const found = [];
    const tryAdd = (kind, id, ent) => {
      const stems = [].concat(ent.stem || ent.name.split(/\s+/).filter((w) => /^[А-ЯЁ]/.test(w)).slice(0, 1));
      for (let k = 0; k < stems.length; k += 1) {
        const re = new RegExp(`(^|[^А-Яа-яЁё])(${escRe(stems[k])}[а-яё]*)`);
        const m = re.exec(text);
        if (m) {
          const start = m.index + m[1].length;
          const end = start + m[2].length;
          if (!found.some((f) => start < f.end && end > f.start)) found.push({ start, end, kind, id });
          return;
        }
      }
    };
    arr(x.people).forEach((id) => { if (S.people[id]) tryAdd('p', id, S.people[id]); });
    arr(x.places).forEach((id) => { if (S.places[id]) tryAdd('l', id, S.places[id]); });
    found.sort((a, b) => a.start - b.start);
    let out = '';
    let pos = 0;
    found.forEach((f) => { out += `${text.slice(pos, f.start)}[[${f.kind}:${f.id}|${text.slice(f.start, f.end)}]]`; pos = f.end; });
    return out + text.slice(pos);
  }
  function assemble(s) {
    const t = s.talk;
    const answered = t.turns.filter((x) => x.src);
    const srcIds = answered.map((x) => x.src);
    const k = s.chapters.length + 1;
    const id = `${s.id}-ch${k}`;
    const titled = answered.find((x) => x.topicTitle && x.topicTitle !== 'Фото');
    const blocks = [];
    srcIds.forEach((sid) => {
      const x = S.sources[sid];
      if (x.photo) blocks.push({ t: 'fig', img: { src: x.photo.src, w: x.photo.w, h: x.photo.h, alt: 'Фото, приложенное к ответу' }, caption: 'Фото из разговора.', credit: 'Загружено вами' });
      blocks.push({ t: 'p', src: sid, text: autoLink(x) });
    });
    const qid = srcIds.find((sid) => !S.sources[sid].typed);
    if (qid) {
      const qx = S.sources[qid];
      const first = ((qx.text.match(/[^.!?…]+[.!?…]/) || [qx.text])[0]).trim().replace(/\.$/, '');
      blocks.splice(Math.min(1, blocks.length), 0, { t: 'quote', src: qid, by: s.narratorId, text: first, dur: fmtTime(Math.min(parseDur(qx.dur), 12)) });
    }
    S.chapters[id] = { story: s.id, n: k, title: titled ? titled.topicTitle : `Глава ${k}`, sources: srcIds, blocks, fresh: true };
    s.chapters.push(id);
    s.sessions.push({ n: t.session, date: 'сегодня', answers: srcIds.length });
    const pos = t.pos;
    s.talk = newTalk(t.session + 1);
    s.talk.pos = pos;
    s.updated = 'только что';
    return id;
  }
  function openFinish(s) {
    if (locked(s.talk) || s.talk.typedDraft?.trim()) return;
    const n=storySources(s.id).filter(x=>x.session===s.talk.session && !x.intro).length;
    $('#confirmInner').innerHTML = `
      <header class="modal-head">
        <div class="od-stack" style="--od-gap:4px"><p class="eyebrow">Глава ${s.chapters.length+1}</p><h2 id="confirmTitle">Завершить разговор?</h2></div>
        <button class="icon-btn" type="button" data-action="close-dialog" aria-label="Закрыть">${icon('i-x')}</button>
      </header>
      <div class="modal-body" id="confirmBody">
        <p>Все записи этого разговора (${n}) войдут в одну главу. У каждого абзаца будет ссылка на исходный ответ.</p>
        <p class="help" style="margin-top:12px">Следующий разговор начнёт новую главу.</p>
      </div>
      <footer class="modal-foot">
        <button class="btn btn-secondary" type="button" data-action="close-dialog">Ещё поговорить</button>
        <button class="btn btn-primary" type="button" data-action="assemble">${icon('i-book')}<span>Собрать главу</span></button>
      </footer>`;
    rememberFocus();
    $('#confirmDialog').showModal();
    moveToasts();
  }
  async function assembleSession(sid,session) {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),120000);
    try {
      return await API.assemble(sid,session,controller.signal);
    } catch (error) {
      if (error.status && error.status<500) throw error;
      // Сервер мог закончить работу до потери подтверждения. Сначала проверяем книгу.
      const check=new AbortController();
      const timeout=setTimeout(()=>check.abort(),10000);
      try {
        const snapshot=await API.state(check.signal);
        const story=snapshot.stories.find(item=>item.id===sid);
        const chapterId=story?.chapters.find(id=>{
          const ch=snapshot.chapters[id];
          return ch?.story===sid && ch.session===session;
        });
        if (chapterId) return {chapterId,chapter:snapshot.chapters[chapterId],story};
      } catch { /* Повтор с тем же номером сессии безопасен. */ }
      finally { clearTimeout(timeout); }
      throw Error('Не удалось подтвердить сохранение главы. Проверьте соединение.');
    } finally { clearTimeout(timer); }
  }

  async function runAssemble(s) {
    if (locked(s.talk)) return;
    const dialog=$('#confirmDialog'), body=$('#confirmBody');
    const here=()=>parseRoute().sid===s.id && parseRoute().view==='talk';
    const visible=()=>body.isConnected && dialog.open && here();
    const steps = ['Собираем текст из ответов', 'Связываем людей, места и события', 'Добавляем ссылки на исходные записи'];
    let k = 0;
    $('#confirmInner .modal-foot').innerHTML = `<button class="btn btn-primary" type="button" disabled aria-busy="true"><span>Собираем главу…</span></button>`;
    const draw = () => { body.innerHTML = stepsHTML(steps, k, 'Сборка главы'); };
    draw();
    const done = (id) => {
      clearTimeout(S.timers.asm);
      $('#confirmDialog').close();
      location.hash = `#/s/${s.id}/chapter/${id}`;
      toast('Глава собрана');
    };
    if (!D.server) { // чистый прототип без бэкенда
      const tick = () => { k += 1; if (k >= steps.length) { done(assemble(s)); return; } draw(); S.timers.asm = setTimeout(tick, 650); };
      S.timers.asm = setTimeout(tick, 650);
      return;
    }
    // Редактор работает несколько секунд: шаги идут, последний ждёт ответа сервера
    let timer;
    const tick = () => {
      if (!visible() || k>=steps.length-1) return;
      k+=1;
      draw();
      timer=setTimeout(tick,1500);
    };
    timer=setTimeout(tick,1500);
    s.talk.rec='assembling';
    rerender();
    try {
      const result = await assembleSession(s.id,s.talk.session);
      S.chapters[result.chapterId] = Object.assign(result.chapter, { fresh: true });
      s.talk = newTalk(result.story.interview?.session || s.talk.session + 1);
      mergeStory(s, result.story);
      if (visible()) done(result.chapterId);
      else {
        if (here()) {
          s.talk.readyChapter=result.chapterId;
          rerender('#main h1',true);
        } else if (parseRoute().view==='library') {
          album.refreshStory();
          fitReader();
        }
        toast('Глава собрана. Она доступна в оглавлении.');
      }
    } catch (e) {
      s.talk.rec='idle';
      if (here()) rerender();
      if (!visible()) {
        toast('Сборка главы не подтверждена. Вернитесь к разговору для повтора.');
        return;
      }
      $('#confirmBody').innerHTML = `<p>${esc(e.message)}</p><p class="help" style="margin-top:12px">Ответы сохранены — можно попробовать ещё раз.</p>`;
      $('#confirmInner .modal-foot').innerHTML = `<button class="btn btn-secondary" type="button" data-action="close-dialog">Закрыть</button><button class="btn btn-primary" type="button" data-action="assemble">Повторить</button>`;
    } finally { clearTimeout(timer); }
  }

  /* ---------- журнал агентов ---------- */
  const AGENT = { interviewer: 'Интервьюер', archivist: 'Архивист', editor: 'Редактор' };
  const TOOL = { find_person: 'найти человека', get_person: 'карточка человека', list_events: 'хронология', open_topics: 'незаконченные темы' };
  function traceSummary(t) {
    const r = t.result || {};
    if (t.agent === 'interviewer') return `Вопрос: «${r.question?.text || ''}»`;
    if (t.agent === 'editor') return `Глава «${r.title || ''}» · ${(r.blocks || []).length} ${plural((r.blocks || []).length, 'блок', 'блока', 'блоков')}`;
    const add = r.add || {};
    const names = [...(add.people || []), ...(add.places || [])].map((x) => x.name);
    const parts = [];
    if (names.length) parts.push(`новое: ${names.join(', ')}`);
    if ((add.events || []).length) parts.push(`событий: ${add.events.length}`);
    if ((r.refs?.people || []).length + (r.refs?.places || []).length) parts.push(`узнал известных: ${(r.refs.people || []).length + (r.refs.places || []).length}`);
    if ((r.links || []).length) parts.push(`связей: ${r.links.length}`);
    if ((r.clarify || []).length) parts.push(`уточнить: ${r.clarify.length}`);
    return parts.join(' · ') || 'Новых сведений нет';
  }
  function traceHTML(list) {
    if (!list.length) return '<p class="help">Агенты по этой истории ещё не запускались.</p>';
    return `<ol class="od-stack" style="--od-gap:16px;list-style:none;padding:0;margin:0">${list.slice().reverse().map((t) => `
      <li class="od-stack" style="--od-gap:4px">
        <p><strong>${esc(AGENT[t.agent] || t.agent)}</strong> <span class="help">· ${esc(t.at || '')} · ${(t.ms / 1000).toFixed(1)} с · ${esc(t.mock ? 'MOCK' : (t.model || ''))}</span>${t.fallback ? ` <span class="help" style="color:#b3261e" title="${esc(t.error || '')}">· ошибка LLM, ответ-заглушка</span>` : ''}</p>
        ${(t.tool_calls || []).map((c) => `<p class="help">${icon('i-users', 'ico-sm')} память: ${esc(TOOL[c.tool] || c.tool)}(${esc(Object.values(c.args || {}).join(', '))}) → ${Array.isArray(c.result) ? `${c.result.length} ${plural(c.result.length, 'результат', 'результата', 'результатов')}` : (c.result ? 'найдено' : 'пусто')}</p>`).join('')}
        <p>${esc(traceSummary(t))}</p>
        <details><summary class="help">Ответ агента целиком</summary><pre style="white-space:pre-wrap;font-size:12px;max-height:240px;overflow:auto">${esc(JSON.stringify(t.result, null, 1))}</pre></details>
      </li>`).join('')}</ol>`;
  }
  async function openTrace(s) {
    openSheet('Журнал агентов', '<p class="help">Загружаем…</p>');
    try { $('#sheetBody').innerHTML = traceHTML(await API.trace(s.id)); }
    catch (e) { $('#sheetBody').innerHTML = `<p class="help">Не удалось загрузить журнал: ${esc(e.message)}</p>`; }
  }

  /* ---------- правка абзацев и фото в главе ---------- */
  function relink(oldText, newText) {
    const toks = [];
    String(oldText).replace(TOK, (m, k, id, label) => { toks.push({ k, id, label }); return m; });
    let out = newText;
    const ph = [];
    toks.forEach((tk) => {
      const i = out.indexOf(tk.label);
      if (i < 0) return;
      ph.push(`[[${tk.k}:${tk.id}|${tk.label}]]`);
      out = `${out.slice(0, i)}\u0001${ph.length - 1}\u0002${out.slice(i + tk.label.length)}`;
    });
    return out.replace(/\u0001(\d+)\u0002/g, (m, n) => ph[Number(n)]);
  }

  async function loadImage(file, options = {}) {
    const invalid=Memoir.photoError(file);
    if (invalid) throw new Error(invalid);
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(Object.assign(new Error('Не удалось прочитать изображение'),{invalidImage:true})); img.src = url; });
      if (img.naturalWidth*img.naturalHeight>40000000) throw Object.assign(new Error('Выберите снимок до 40 мегапикселей'),{invalidImage:true});
      options.signal?.throwIfAborted();
      const result = await API.upload(file, options);
      return {...result, w: img.naturalWidth, h: img.naturalHeight};
    } finally { URL.revokeObjectURL(url); }
  }

  function endPhotoUpload(s) {
    const t=s.talk;
    t.photoController?.abort();
    t.photoController=null;
    t.rec=t.pendingPhoto.previous;
    t.pendingPhoto=null;
    redrawTalk(s,t.rec==='typing'?'#typed':'.extra-options summary');
    return persistDraft(s);
  }
  async function attachPhoto(s,file) {
    const t=s.talk;
    if (file) {
      if (locked(t) || t.loadingQuestion) return;
      const invalid=Memoir.photoError(file);
      if (invalid) { toast(invalid); return; }
      t.pendingPhoto={file,previous:t.rec};
      t.localSaved=false;
    } else if (t.rec!=='photo-error' || !t.pendingPhoto) return;
    const controller=new AbortController();
    t.photoController=controller;
    t.rec='uploading';
    redrawTalk(s,'#recorder');
    await persistDraft(s);
    if (controller.signal.aborted) return;
    try {
      const ph=await loadImage(t.pendingPhoto.file,{interviewStory:s.id,signal:controller.signal});
      if (controller.signal.aborted) return;
      t.photo=ph;
      await endPhotoUpload(s);
      if (S.route.sid===s.id && S.route.view==='talk') toast(ph.analysis?.status==='ready'?'Фото прикреплено. Учту детали в следующем вопросе.':'Фото прикреплено к ответу');
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e.invalidImage || (e.status>=400 && e.status<500 && ![408,429].includes(e.status))) {
        await endPhotoUpload(s);
        toast(e.message);
        return;
      }
      t.photoController=null;
      t.rec='photo-error';
      await persistDraft(s);
      if (t.rec==='photo-error') redrawTalk(s,'[data-action="photo-retry"]');
    }
  }

  /* ---------- создание истории ---------- */
  // Продолжить конкретную запись можно только по её ссылке в оглавлении.
  let startingStory=false;
  async function beginStory(mode, file=null, narrator='Я') {
    if (startingStory) return;
    if (!D.server) { toast('Для записи откройте приложение с работающим сервером.'); return; }
    const origin=location.hash;
    startingStory=true;
    const status=$('#start-status');
    if (status) status.textContent=file?'Открываем фото…':'Открываем запись…';
    try {
      const cover=file?await loadImage(file):null;
      const own=narrator==='Я';
      const s=await API.createStory({quick:true,type:'family',title:cover?'История фотографии':'Новое воспоминание',
        narrator:own && D.user.login ? D.user.fullName : narrator, relation:own && !D.user.family?.active?'я':'',cover});
      s.demo=false;
      s.talk=newTalk(s.interview?.session || 1);
      s.talk.photo=s.interview?.photo || cover;
      S.stories.unshift(s);
      if (origin!==location.hash) return;
      if (!s.quick) throw new Error('Обновите сервер и откройте страницу заново.');
      const t=s.talk;
      const available=!locked(t) && !t.typedDraft?.trim() && !t.blob;
      if (available && mode==='text') t.rec='typing';
      else if (available && mode==='voice') t.rec='idle';
      else if (t.typedDraft && !locked(t)) t.rec='typing';
      t.launch=available ? mode : null;
      location.hash=`#/s/${s.id}/talk`;
    } catch (e) { toast(e.message || 'Не удалось открыть запись'); }
    finally { startingStory=false; if (status) status.textContent=''; }
  }

  function openCreate() {
    $('#drawer').close();
    openSheet('Новая история',`<form id="new-story" class="od-stack" style="--od-gap:20px">
      <label for="narrator-name">Рассказчик <span class="help">· по желанию</span></label>
      <input class="input" id="narrator-name" placeholder="Я" maxlength="80">
      <p class="help">Можно указать, например, «Бабушка Анна». Это подпись в книге. Для записи со слов близкого ему не нужно входить.</p>
      <button class="btn btn-primary" type="submit">Начать</button></form>`);
    $('#new-story').onsubmit=e=>{
      e.preventDefault();
      const name=$('#narrator-name').value.trim();
      $('#sheet').close();
      beginStory('idle',null,!name || name.toLowerCase()==='я'?'Я':name);
    };
  }


  /* ---------- тосты и объявления ---------- */
  function moveToasts() {
    const host = document.querySelector('dialog[open]') || document.body;
    const box = $('#toasts');
    if (box.parentElement !== host) host.appendChild(box);
  }
  function toast(msg) {
    moveToasts();
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `${icon('i-check', 'ico-sm')}<span>${esc(msg)}</span>`;
    $('#toasts').appendChild(el);
    setTimeout(() => { el.classList.add('is-out'); setTimeout(() => el.remove(), 220); }, 3200);
  }
  function announce(msg) {
    const el = $('#srLive');
    el.textContent = '';
    setTimeout(() => { el.textContent = msg; }, 40);
  }

  /* ---------- маршрутизация и отрисовка ---------- */
  function parseRoute() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    // A plain URL introduces the service. #/ remains a direct link to the book desk.
    if (!location.hash || parts[0]==='welcome' || parts[0]==='guide') {
      if (parts[1]==='sample') return {view:'sample',sub:parts[2],sampleSource:parts[0]};
      return parts[0]==='guide'?{view:'guide',sub:parts[1]}:{view:'welcome'};
    }
    if (parts[0]==='sample') return {view:'sample',sub:parts[1]};
    if (parts[0] === 'library') return {view:'library'};
    if (parts[0] === 'family' || (parts[0]==='s' && parts[2]==='archive' && parts[3]==='tree')) {
      const story=album.familyStory();
      return {view:'archive',sid:story?.id,sub:'tree',chapter:parts[0]==='family'?parts[1]:null};
    }
    if (parts[0] === 's' && getStory(parts[1])) {
      return { view: ['talk', 'chapter', 'archive', 'discover'].includes(parts[2]) ? parts[2] : 'talk', sid: parts[1], sub: parts[3] || null, chapter: parts[4] || null };
    }
    return { view: 'home' };
  }
  function render() {
    stopVoice();
    closePopover();
    const r = parseRoute();
    const previous = S.route;
    const openingBook=(previous.view==='home' && r.view==='chapter') ||
      (previous.view==='welcome' && r.sampleSource);
    const opening=openingBook ? album.captureCover?.() : null;
    discover.leave(previous, r);
    S.route = r;
    $('#main').innerHTML = r.view==='guide' ? PomnuGuide.html(r.sub,icon,discover.homeStory()) :
      r.view==='welcome' ? album.welcome() :
      r.view==='home' ? album.home() : r.view==='library' ? album.library() :
      r.view==='sample' ? sampleReader(r.sub,r.sampleSource) : storyHTML(r);
    updateVoiceStatus();
    const view=$('#transcript');
    if (view) view.scrollTop=view.scrollHeight;
    $('#nav').innerHTML = album.mast(r);
    $('#drawerNav').innerHTML = r.view==='welcome' || r.sampleSource ? '' : navHTML(r.sid || r.view);
    album.afterRender(previous, r);
    fitReader();
    album.openCover?.(opening);
    document.title = r.view==='guide' ? `${PomnuGuide.find(r.sub)?.name || 'Инструкция'} — Помню` :
      r.view==='welcome' ? 'Помню — история семьи вашим голосом' :
      r.view==='home' ? 'Помню — истории, рассказанные голосом' :
      r.view==='sample' ? 'Поездка в Томск — Помню' : r.sub==='tree' ? (r.chapter==='people'?'Все люди — Помню':'Семейное древо — Помню') : r.view==='library' ? 'Оглавление — Помню' : `${getStory(r.sid).title} — Помню`;
    if (narration) setSpeakBtn(true);
  }
  function rerender(focusSel, reveal) {
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    if (!focusSel) return;
    const el = $(focusSel);
    if (!el) return;
    el.focus({ preventScroll: true });
    if (reveal) el.scrollIntoView({ block: 'center', behavior: album.canAnimate() ? 'smooth' : 'auto' });
  }
  let bookFullscreen=false;
  document.addEventListener('fullscreenchange',()=>{
    bookFullscreen=document.fullscreenElement===document.documentElement && !!$('.reader-menu');
    const action=$('[data-action="book-fullscreen"] span');
    if (action) action.textContent=bookFullscreen?'Выйти из полного экрана':'На весь экран';
  });
  function navigate() {
    if (bookFullscreen && parseRoute().view!=='chapter') document.exitFullscreen().catch(()=>{});
    if ($('#confirmDialog')?.open) $('#confirmDialog').close();
    S.stories.forEach(s => {
      delete s.talk.readyChapter;
      if (s.talk.rec === 'recording') stopRec(s);
      else if (s.talk.rec === 'starting') cancelRec(s);
    });
    clearTimeout(S.timers.asm);
    stopSpeak();
    closePopover();
    Object.keys(S.chapters).forEach((id) => { if (S.chapters[id].freshShown) S.chapters[id].fresh = false; });
    S.edit = false;
    S.editing = null;
    render();
    window.scrollTo(0, S.scroll[location.hash || '#/welcome'] || 0);
    if (!S.first) {
      const h = $('#main h1');
      if (h) h.focus({ preventScroll: true });
      const page = $('#main .page');
      if (page && !$('.opening-stage') && album.canAnimate() && !page.classList.contains('reader')) page.classList.add('is-entering');
    }
    S.first = false;
    const current = getStory(S.route.sid);
    if (current && S.route.view === 'talk') {
      const launch=current.talk.launch;
      current.talk.launch=null;
      loadQuestion(current).then(()=>{
        if (S.route.sid!==current.id || S.route.view!=='talk' || !currentQuestion(current)) return;
        if (launch==='voice') startRec(current);
        if (launch==='text') $('#typed')?.focus({preventScroll:true});
      });
    }
  }

  /* ---------- события ---------- */
  document.addEventListener('click', async (e) => {
    const menu=$('.reader-menu[open]');
    if (menu && (!menu.contains(e.target) || e.target.closest('a,[data-action]'))) {
      menu.open=false;
      if (menu.contains(e.target)) menu.querySelector('summary').focus({preventScroll:true});
    }
    if (!e.target.closest('.extra-options') && $('.extra-options[open]')) $('.extra-options').open=false;
    if (e.target.closest('[data-skip]')) { e.preventDefault(); $('#main').focus(); return; }
    const dlgLink = e.target.closest('dialog a[href^="#/"]');
    if (dlgLink) { const d = dlgLink.closest('dialog'); if (d.open) d.close(); }
    if (!e.target.closest('#popover') && !e.target.closest('[data-action="mention"]')) closePopover();

    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const more=el.closest('.extra-options');
    if (more) { more.open=false; more.querySelector('summary').focus({preventScroll:true}); }
    if (el.closest('#drawerNav') && ['materials','decline','trace'].includes(el.dataset.action)) $('#drawer').close();
    const a = el.dataset.action;
    const s = S.route.sid ? getStory(S.route.sid) : null;
    const t = s ? s.talk : null;

    switch (a) {
      case 'guide-keeper': $('#ask-pomnu').click(); break;
      case 'welcome-jump': {
        e.preventDefault();
        const target=document.getElementById(el.getAttribute('aria-controls'));
        const top=target.id==='welcome-top';
        (top?$('#welcome-title'):target).focus({preventScroll:true});
        const behavior=album.canAnimate()?'smooth':'auto';
        if (top) window.scrollTo({top:0,behavior});
        else target.scrollIntoView({block:'start',behavior});
        break;
      }
      case 'account':
        $('#drawer').close();
        account.open();
        break;
      case 'create': openCreate(); break;
      case 'start-story':
        if (el.dataset.mode==='photo') $('#startPhoto').click();
        else beginStory(el.dataset.mode);
        break;
      case 'tally': showTally(s,el.dataset.kind); break;
      case 'materials': openSheet('Материалы',materialsHTML(s)); break;
      case 'clarifications': openSheet('Уточнения',materialsHTML(s)); break;
      case 'open-drawer': rememberFocus(); $('#drawer').showModal(); break;
      case 'close-dialog': { const d = el.closest('dialog'); if (d) d.close(); break; }
      case 'rec-start': if (s) startRec(s); break;
      case 'rec-stop': if (s) stopRec(s); break;
      case 'rec-cancel': if (s) cancelRec(s); break;
      case 'rec-retry': if (s) retryRec(s); break;
      case 'rec-manual':
        if (s && t.rec==='error' && t.audio && t.canTranscribe) {
          t.rec='review'; t.error=''; persistDraft(s); redrawTalk(s,'#draft');
        }
        break;
      case 'rec-again':
        if (s && !t.pendingAnswer) {
          await discardDraft(s);
          t.rec='idle';
          if (t.photo || s.interview?.photo) await persistDraft(s);
          redrawTalk(s);
        }
        break;
      case 'audio-upload': $('#audioUpload')?.click(); break;
      case 'question-retry': if (s) loadQuestion(s, true); break;
      case 'rec-type': if (s) { t.rec = 'typing'; rerender('#typed'); } break;
      case 'rec-idle': if (s && !t.pendingAnswer) { t.rec = 'idle'; rerender('[data-action="rec-start"]'); } break;
      case 'save-answer': if (s) saveAnswer(s); break;
      case 'save-typed': {
        if (!s) break;
        const area = $('#typed');
        const v = area.value.trim();
        if (!v) {
          $('#typedErr').hidden = false;
          area.classList.add('is-invalid');
          area.setAttribute('aria-invalid', 'true');
          area.focus();
          break;
        }
        saveAnswer(s, v);
        break;
      }
      case 'skip': if (s) skipQuestion(s, false); break;
      case 'decline': if (s) skipQuestion(s, true); break;
      case 'photo-retry': if (s) await attachPhoto(s); break;
      case 'photo-cancel': if (t?.pendingPhoto) await endPhotoUpload(s); break;
      case 'attach': $('#photoInput').click(); break;
      case 'remove-photo': if (s) { t.photo = null; t.photoQ = null; persistDraft(s); rerender('#qText'); toast('Фото убрано'); } break;

      case 'play': toggleVoice(el); break;
      case 'retry-voice': {
        const player = $('#sheetBody .voice');
        if (player) { player.focus({preventScroll:true}); toggleVoice(player); }
        break;
      }
      case 'next-conversation':
        if (s && t.readyChapter) {
          delete t.readyChapter;
          rerender();
          await loadQuestion(s);
        }
        break;
      case 'finish': if (s) openFinish(s); break;
      case 'assemble': if (s) runAssemble(s); break;
      case 'trace': if (s) openTrace(s); break;
      case 'clarify': if (s) resolveClarify(s, el.dataset.id, el.dataset.v); break;
      case 'mention': openPopover(el); break;
      case 'close-pop': closePopover(true); break;
      case 'demo-person': openSheet('Вымышленная семья',album.demoPerson(el.dataset.id)); break;
      case 'person': if (S.people[el.dataset.id]) openSheet('Карточка человека', personHTML(el.dataset.id)); break;
      case 'place': if (S.places[el.dataset.id]) openSheet('Место', placeHTML(el.dataset.id)); break;
      case 'source': if (S.sources[el.dataset.src]) openSheet('Исходный ответ', sourceHTML(el.dataset.src, el.dataset.frag)); break;
      case 'print-book':
        if (s) {
          stopVoice();
          window.openPrintBook(s, {icon, esc});
        }
        break;
      case 'chapter-sources': {
        const ch = S.chapters[el.dataset.ch];
        openSheet(`Записи главы «${ch.title}»`, `<p class="help">Номера в тексте ведут к ответам собеседника. Записи хранятся без изменений.</p><ol class="sec-list">${ch.sources.map((id, i) => mentionItem(Object.assign({ id }, S.sources[id]), null, i+1)).join('')}</ol>`);
        break;
      }
      case 'edit-link': {
        $('#sheetBody').innerHTML = personHTML(el.dataset.id, Number(el.dataset.i));
        const inp = $('#linkEdit');
        if (inp) { inp.focus(); inp.select(); }
        break;
      }
      case 'save-link': {
        const p = S.people[el.dataset.id];
        const link = p && p.links[Number(el.dataset.i)];
        const input = $('#linkEdit'), v = input.value.trim();
        if (!v) { toast('Укажите связь или нажмите «Отмена»'); input.focus(); break; }
        if (link && v !== link.label) {
          if (!D.server) { toast('Для сохранения откройте сайт с работающим сервером.'); break; }
          input.readOnly = el.disabled = true;
          try {
            p.links[Number(el.dataset.i)] = await API.editLink(el.dataset.id,Number(el.dataset.i),link,v);
            if (S.route.sub==='tree') { $('#main').innerHTML=album.tree(getStory(S.route.sid),S.route.chapter); album.sizeTree(); }
            toast('Связь исправлена');
          } catch (error) {
            toast(error.status ? error.message : 'Не удалось сохранить связь. Проверьте подключение и повторите.');
            break;
          } finally { input.readOnly = el.disabled = false; }
          if (!el.isConnected) break;
        }
        $('#sheetBody').innerHTML = personHTML(el.dataset.id);
        const back = $(`#sheetBody [data-action="edit-link"][data-i="${el.dataset.i}"]`);
        if (back) back.focus();
        break;
      }

      case 'book-fullscreen':
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else await document.documentElement.requestFullscreen();
        } catch { toast('Браузер не разрешил полноэкранный режим.'); }
        break;
      case 'toggle-edit': S.edit = !S.edit; S.editing = null; rerender('.reader-menu summary'); break;
      case 'discard-edit':
        chapterDrafts.clear(el.dataset.ch);
        rerender('.reader-menu summary');
        break;
      case 'edit-blk':
        S.edit = true;
        S.editing = `${el.dataset.ch}:${el.dataset.i}`; rerender('#ed',true); break;
      case 'cancel-blk':
        chapterDrafts.clear(el.dataset.ch);
        S.editing = null; rerender(`[data-action="edit-blk"][data-ch="${el.dataset.ch}"][data-i="${el.dataset.i}"]`); break;
      case 'save-blk': {
        const chapter = S.chapters[el.dataset.ch], title = el.dataset.i==='title';
        const b = title ? null : chapter.blocks[Number(el.dataset.i)];
        const input = $('#ed'), v = input.value.trim();
        const saving = chapterDrafts.read(el.dataset.ch);
        if (!v) { toast(title?'Введите название главы':'Введите текст абзаца или нажмите «Отмена»'); input.focus(); break; }
        if (v !== (title ? chapter.title : plain(b.text))) {
          if (!D.server) { toast('Для сохранения откройте сайт с работающим сервером.'); break; }
          input.readOnly = el.disabled = true;
          const cancel = el.parentElement.querySelector('[data-action="cancel-blk"]');
          cancel.disabled = true;
          try {
            if (title) {
              const updated = await API.editTitle(el.dataset.ch,chapter.title,v);
              chapter.title = updated.title;
              toast('Название главы сохранено');
            } else {
              chapter.blocks[Number(el.dataset.i)] = await API.editBlock(el.dataset.ch,Number(el.dataset.i),b,relink(b.text,v));
              toast('Абзац сохранён. Исходная запись не изменилась');
            }
          } catch (error) {
            if (error.status===409) {
              if (!await compareChapterEdit(chapter,el,saving)) {
                toast('В книге есть другая правка. Не удалось загрузить её для сравнения. Ваш текст остался в поле.');
              }
              break;
            }
            toast(error.status ? error.message : 'Текст остался в поле. Проверьте подключение и повторите сохранение.');
            break;
          } finally { input.readOnly = el.disabled = cancel.disabled = false; }
        }
        if (saving) chapterDrafts.clear(el.dataset.ch,saving);
        if (!el.isConnected) break;
        S.editing = null;
        rerender(`[data-action="edit-blk"][data-ch="${el.dataset.ch}"][data-i="${el.dataset.i}"]`);
        break;
      }
      case 'slot-upload': S.slot = { ch: el.dataset.ch, i: Number(el.dataset.i) }; $('#slotInput').click(); break;

      default: break;
    }
  });

  document.addEventListener('change', async (e) => {
    const input = e.target;
    if (input.id === 'audioUpload') {
      const story = getStory(S.route.sid); const file = input.files?.[0]; input.value = '';
      if (!story || !file || locked(story.talk)) return;
      if (!file.size || !Memoir.audioExt(file)) { toast('Выберите непустой файл MP3, WAV, M4A, MP4, OGG или WebM'); return; }
      if (file.size > 25 * 1024 * 1024) { toast('Аудиофайл должен быть меньше 25 МБ'); return; }
      story.talk.rec = 'stopping'; redrawTalk(story);
      await acceptRecording(story, file, 0);
    } else if (input.id === 'photoInput') {
      const s = S.route.sid ? getStory(S.route.sid) : null;
      const file = input.files && input.files[0];
      input.value = '';
      if (!s || !file) return;
      await attachPhoto(s,file);
    } else if (input.id === 'slotInput') {
      const file = input.files && input.files[0];
      input.value = '';
      const target = S.slot;
      S.slot = null;
      if (!file || !target) return;
      if (!D.server) { toast('Для сохранения откройте сайт с работающим сервером.'); return; }
      const ch = S.chapters[target.ch], block = ch.blocks[target.i];
      const button = $(`[data-action="slot-upload"][data-ch="${target.ch}"][data-i="${target.i}"]`);
      if (button) button.disabled = true;
      try {
        const ph = await loadImage(file,{galleryStory:ch.story});
        const figure = await API.editBlock(target.ch,target.i,block,ph.src);
        ch.blocks[target.i] = figure;
        if (button?.isConnected) button.closest('figure').outerHTML = blockHTML(figure,target.i,getStory(ch.story),{...ch,id:target.ch});
        toast('Фото добавлено в главу');
      } catch (error) { toast(error.message || 'Не удалось сохранить снимок. Попробуйте ещё раз.'); }
      finally { if (button) button.disabled = false; }
    } else if (input.id === 'startPhoto') {
      const file=input.files?.[0]; input.value='';
      if (file) beginStory('photo',file);
    }
  });

  document.addEventListener('input', (e) => {
    const story = getStory(S.route.sid);
    if (e.target.id==='ed' && S.editing) {
      const {ch,i}=e.target.parentElement.querySelector('[data-action="save-blk"]').dataset;
      const base=originalText(S.chapters[ch],i);
      const wasVolatile=chapterDrafts.volatile();
      if (!chapterDrafts.remember(ch,i,base,e.target.value) && !wasVolatile) {
        toast('Черновик доступен до перезагрузки. Сохраните правку перед закрытием.');
      }
    }
    if (story && ['draft', 'typed'].includes(e.target.id)) {
      story.talk[e.target.id === 'draft' ? 'draft' : 'typedDraft'] = e.target.value;
      persistDraft(story);
    }
    if (story && e.target.id==='typed') {
      for (const action of ['skip','decline','audio-upload','finish','rec-idle']) {
        const button=$(`[data-action="${action}"]`);
        if (button) button.disabled=!!e.target.value.trim() || locked(story.talk);
      }
    }
    if (e.target.id === 'typed' && e.target.value.trim()) {
      e.target.classList.remove('is-invalid');
      e.target.removeAttribute('aria-invalid');
      const err = $('#typedErr');
      if (err) err.hidden = true;
    }
  });

  $$('dialog').forEach((d) => {
    d.addEventListener('close', () => {
      if (d.id === 'confirmDialog') clearTimeout(S.timers.asm);
      if (d.id === 'sheet') stopVoice();
      moveToasts();
      const el = S.lastFocus;
      if (el && document.contains(el) && !el.closest('dialog')) el.focus({ preventScroll: true });
    });
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.id==='typed' && e.key==='Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault(); $('[data-action="save-typed"]')?.click();
    }
    if (e.key==='Escape' && $('.reader-menu[open]')) {
      $('.reader-menu').open=false;
      $('.reader-menu summary').focus();
    }
    if (e.key==='Escape' && $('.extra-options[open]')) {
      $('.extra-options').open=false;
      $('.extra-options summary').focus();
    }
    if (e.key === 'Escape' && !$('#popover').hidden) { e.preventDefault(); closePopover(true); }
  });
  window.addEventListener('scroll', () => {
    S.scroll[location.hash || '#/welcome'] = window.scrollY;
    const pop = $('#popover');
    if (!pop.hidden && !pop.classList.contains('as-sheet')) closePopover();
  }, { passive: true });
  window.addEventListener('resize', () => closePopover());
  window.addEventListener('hashchange', navigate);
  if (window.speechSynthesis && typeof window.speechSynthesis.getVoices === 'function') window.speechSynthesis.getVoices();

  window.addEventListener('beforeunload', e => {
    if (chapterDrafts.volatile() || S.stories.some(s => (s.talk.pendingPhoto && !s.talk.localSaved) || ['starting', 'recording', 'stopping', 'saving', 'processing'].includes(s.talk.rec))) {
      e.preventDefault(); e.returnValue = '';
    }
  });
  async function bootVoice() {
    for (const story of S.stories) {
      try {
        const draft = await PomnuVoice.draft('get', story.id);
        const session=story.talk.session;
        const older=draft && draft.session<session && !draft.pendingAnswer && (draft.typedDraft || draft.draft || draft.blob || draft.audio);
        if (draft && (draft.session === session || older)) {
          Object.assign(story.talk, draft, {localSaved: true, session});
          if (older || draft.sessionChanged) {
            Object.assign(story.talk,{sessionChanged:true,saveError:sessionNotice,prompts:[]});
          }
          if (draft.blob) story.talk.blobUrl = URL.createObjectURL(draft.blob);
          story.talk.rec = draft.pendingAnswer?.typed || draft.mode === 'typing' ? 'typing' :
            draft.draft || (draft.mode === 'review' && draft.audio) ? 'review' :
            draft.typedDraft ? 'typing' : draft.blob || draft.audio ? 'error' : 'idle';
          if (draft.pendingPhoto?.file && !draft.pendingAnswer) story.talk.rec='photo-error';
          if (draft.pendingAnswer) story.talk.saveError = 'Сохранение не подтверждено.';
        }
      } catch (_) { /* Блокировка IndexedDB не мешает открыть приложение. */ }
    }
    navigate();
    if (D.server) API.health().then(h => {
      voiceHealth = h;
      liveStt = !!h.live_stt;
      updateVoiceStatus();
      document.body.classList.toggle('demo-agents',h.mock);
    }).catch(() => { liveStt = false; updateVoiceStatus(); });
  }
  const discover = window.createDiscoveries({S, D, esc, icon, toast, getStory, storySources, storyPeople,
    storyEvents, mergeStory, rerender, openSheet, sourceHTML, speak, stopSpeak, stopVoice});
  const album = window.createAlbum({S,esc,icon,plural,initials,storyPeople,storySources,storyPlaces,
    getStory,narratorLine,discover,reduceMotion});
  const account=window.createAccount({D,esc,icon,openSheet,toast,
    hasGuestWork:()=>S.stories.some(s=>Memoir.isPersonal(s) && (s.talk.turns.length || s.talk.typedDraft || s.talk.photo || s.talk.blob || s.chapters.length)),
    busy:()=>chapterDrafts.volatile() || startingStory || S.stories.some(s=>['starting','recording','stopping','saving','processing','assembling'].includes(s.talk.rec))});
  bootVoice().then(()=>account.afterBoot());
})();
