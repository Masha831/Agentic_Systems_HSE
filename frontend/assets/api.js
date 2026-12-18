/* Клиент API «Помню». Все вызовы бэкенда — только через этот файл.
   Контракт: docs/contract.md. */
window.API = (function () {
  'use strict';
  async function req(method, url, body, isForm, headers = {}, signal) {
    const version=window.POMNU?.user?.version;
    const opt = { method, signal, headers: { ...headers } };
    if (version) opt.headers['X-Pomnu-Book']=version;
    if (body !== undefined) {
      if (isForm) opt.body = body;
      else { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    }
    const r = await fetch(url, opt);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((data.detail && (data.detail.message || data.detail)) || r.statusText); e.status = r.status; e.data = data.detail; throw e; }
    return data;
  }
  const printPath = sid => `/api/stories/${encodeURIComponent(sid)}/print`;
  return {
    printPreview: (sid, cover, signal) => req('POST', printPath(sid) + '/preview', {cover}, false, {}, signal),
    printOrders: sid => req('GET', printPath(sid) + '/orders'),
    reservePrint: (sid, body) => req('POST', printPath(sid) + '/orders', body),
    printFile: (sid, id) => `${printPath(sid)}/orders/${encodeURIComponent(id)}/pdf`,
    account: (action,body={})=>req('POST','/api/account/'+action,body),
    liveUrl: (sid) => `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/stories/${encodeURIComponent(sid)}/transcribe/live${window.POMNU?.user?.version ? "?book="+window.POMNU.user.version : ""}`,
    discovery: (sid, entry) => req('POST', '/api/stories/' + encodeURIComponent(sid) + '/discoveries', entry),
    compare: (sid, version) => req('POST', '/api/stories/' + encodeURIComponent(sid) + '/compare', {version}),
    assistant: (sid, question, previous) => req('POST', '/api/stories/' + encodeURIComponent(sid) + '/assistant', {question, previous}),
    health: () => req('GET', '/api/health'),
    state: signal => req('GET', '/api/state', undefined, false, {}, signal),
    createStory: (s) => req('POST', '/api/stories', s),               // {type,title,about,narrator,relation,cover}
    cue: (sid, text, question) => req('POST', '/api/stories/' + encodeURIComponent(sid) + '/cue', {text, question}),
    question: (sid) => req('GET', `/api/stories/${sid}/question`),     // → {text,why,topic,topicTitle}
    transcribe(sid, blob) {                                             // → {text,audio,dur}; 502 → e.data.audio сохранён
      const f = new FormData();
      const ext = Memoir.audioExt(blob) || 'webm';
      f.append('audio', blob, `answer.${ext}`);
      return req('POST', `/api/stories/${sid}/transcribe`, f, true);
    },
    retryTranscribe(sid, audio) { const f = new FormData(); f.append('audio', audio); return req('POST', `/api/stories/${sid}/transcribe/retry`, f, true); },
    answer: (sid, a, key) => req('POST', `/api/stories/${sid}/answers`, a, false, key ? {'Idempotency-Key': key} : {}),  // {text,typed,edited,audio,dur,photo} → {sourceId,source,added,question,story}
    skip: (sid, declined) => req('POST', `/api/stories/${sid}/skip`, { declined: !!declined }),
    clarify: (sid, cid, value) => req('POST', `/api/stories/${sid}/clarify/${cid}`, { value }),
    assemble: (sid,session,signal) => req('POST', `/api/stories/${sid}/chapters?session=${session}`, undefined, false, {}, signal),     // → {chapterId,chapter,story}
    trace: (sid) => req('GET', `/api/stories/${sid}/trace`),
    patch: (coll, id, body) => req('PATCH', `/api/${coll}/${id}`, body), // coll: people|places|chapters|sources|events|stories
    editBlock: (id, index, previous, value) => req('PATCH', `/api/chapters/${encodeURIComponent(id)}/blocks/${index}`, {previous,value}),
    editTitle: (id, previous, value) => req('PATCH', `/api/chapters/${encodeURIComponent(id)}/title`, {previous,value}),
    editLink: (id, index, previous, value) => req('PATCH', `/api/people/${encodeURIComponent(id)}/links/${index}`, {previous,value}),
    async upload(file, {galleryStory, interviewStory, signal} = {}) {
      const f = new FormData();
      f.append('file', file);
      if (galleryStory) f.append('gallery_story', galleryStory);
      if (interviewStory) f.append('interview_story', interviewStory);
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal?.throwIfAborted();
      signal?.addEventListener('abort',abort,{once:true});
      const timer=setTimeout(abort,60000);
      try {
        const result=await req('POST','/api/uploads',f,true,{},controller.signal);
        if (!/^\/media\/[0-9a-f]{32}\.(jpg|png|webp)$/.test(result?.src)) throw Error('Сервер не подтвердил загрузку фото');
        return result;
      } catch (error) {
        if (controller.signal.aborted && !signal?.aborted) throw Error('Загрузка фото заняла больше минуты. Попробуйте ещё раз.');
        throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort',abort);
      }
    },
    async narrate(text, signal) {
      const r = await fetch('/api/tts', {method:'POST', signal, headers:{'Content-Type':'application/json'}, body:JSON.stringify({text})});
      if (!r.ok) throw Error('Озвучка недоступна');
      return r.blob();
    }
  };
})();
