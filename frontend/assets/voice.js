/* Микрофон и локальные черновики. Ключей и обращений к Яндексу здесь нет. */
window.PomnuVoice = (() => {
  let active = null;
  let opening = null;
  const MAX_SECONDS = 300;
  async function start(onLevel, onLimit, onError = () => {}, liveOptions = null, signal) {
    if (active || (opening && !opening.signal?.aborted)) throw new Error('Запись уже идёт');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      throw new Error('Микрофон доступен на localhost или HTTPS в браузере с поддержкой записи');
    }
    const request = {signal};
    opening = request;
    let stream, state;
    try {
      signal?.throwIfAborted();
      stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}});
      // Разрешение может прийти уже после ухода со страницы. Не запускать даже на мгновение.
      signal?.throwIfAborted();
      const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(stream, type ? {mimeType: type} : {});
      const chunks = [];
      let resolve, reject;
      const result = new Promise((yes, no) => { resolve = yes; reject = no; });
      // Ошибку выдаём при остановке; до этого promise не остаётся необработанным.
      result.catch(() => {});
      state = {stream, recorder, chunks, result, started: performance.now(), context: null, timer: null, limit: null, live: null};
      const release = () => {
        clearInterval(state.timer); clearTimeout(state.limit);
        stream.getTracks().forEach(track => track.stop());
        if (state.context) state.context.close().catch(() => {});
        if (active === state) active = null;
      };
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => {
        const error = new Error('Браузер не смог записать звук. Попробуйте снова.');
        state.live?.cancel(); release(); reject(error); onError(error);
      };
      recorder.onstop = async () => {
        const duration = (performance.now() - state.started) / 1000;
        const blob = new Blob(chunks, {type: recorder.mimeType || type || 'audio/webm'});
        release();
        const live = state.liveResult;
        if (blob.size) resolve({blob, duration, live}); else reject(new Error('Запись пустая. Проверьте микрофон.'));
      };
      if (liveOptions && window.PomnuLive) {
        try {
          state.live = await window.PomnuLive.connect(stream, liveOptions.url, liveOptions.onTranscript, liveOptions.onStatus, signal);
        } catch (_) {
          if (!signal?.aborted) liveOptions.onStatus('Живой текст недоступен. Расшифруем запись после остановки.');
        }
      }
      signal?.throwIfAborted();
      state.started = performance.now();
      recorder.start(1000);
      try { state.live?.begin(); }
      catch {
        state.live.cancel(); state.live = null;
        liveOptions.onStatus('Живой текст недоступен. Расшифруем запись после остановки.');
      }
      active = state;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        state.context = new AudioCtx();
        const analyser = state.context.createAnalyser();
        analyser.fftSize = 256;
        state.context.createMediaStreamSource(stream).connect(analyser);
        const values = new Uint8Array(analyser.fftSize);
        state.timer = setInterval(() => {
          analyser.getByteTimeDomainData(values);
          const rms = Math.sqrt(values.reduce((sum, v) => sum + ((v - 128) / 128) ** 2, 0) / values.length);
          onLevel(Math.min(1, rms * 5));
        }, 120);
      } catch (_) { /* Уровни необязательны: запись продолжает работать. */ }
      state.limit = setTimeout(onLimit, MAX_SECONDS * 1000);
    } catch (error) {
      state?.live?.cancel();
      if (stream) stream.getTracks().forEach(track => track.stop());
      throw error;
    } finally { if (opening===request) opening = null; }
  }
  async function stop() {
    const state = active;
    if (!state) throw new Error('Нет активной записи');
    // Сбой отправки последней порции не должен помешать остановить микрофон.
    if (state.live && !state.liveResult) {
      const live = state.live;
      state.liveResult = (async () => {
        try { return await live.finish(); }
        catch { live.cancel(); return null; }
      })();
    }
    if (state.recorder.state !== 'inactive') state.recorder.stop();
    return state.result;
  }
  async function cancel() {
    if (!active) return;
    active.live?.cancel(); active.live = null;
    try { await stop(); } catch (_) {}
  }
  // Старые записи имеют ключ storyId, новые — [storyId, уникальный номер черновика].
  // Вкладка удерживает только свой ключ. Браузер освобождает блокировку при её закрытии.
  const slots=new Map();
  let queue=Promise.resolve();

  function requestDraft(action,key,value) {
    return new Promise((resolve,reject)=>{
      const open=indexedDB.open('pomnu-voice-drafts'+(globalThis.POMNU?.user?.drafts||''),1);
      open.onupgradeneeded=()=>open.result.createObjectStore('drafts');
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result;
        try {
          const tx=db.transaction('drafts',action==='get'||action==='keys'?'readonly':'readwrite');
          const store=tx.objectStore('drafts');
          const op=action==='keys'?store.getAllKeys():action==='put'?store.put(value,key):
            action==='delete'?store.delete(key):store.get(key);
          tx.oncomplete=()=>resolve(op.result);
          tx.onabort=()=>reject(tx.error || new Error('Локальное сохранение прервано'));
        } catch(err) {reject(err);}
        finally {db.close();}
      };
    });
  }

  async function claim(key) {
    if (!navigator.locks) return ()=>{};
    return new Promise((resolve,reject)=>{
      navigator.locks.request('pomnu:draft:'+JSON.stringify(key),{ifAvailable:true},lock=>{
        if (!lock) {resolve(null);return;}
        return new Promise(release=>resolve(release));
      }).catch(reject);
    });
  }

  function hasContent(value) {
    return !!(value && (value.typedDraft?.trim() || value.draft?.trim() || value.original?.trim() ||
      value.audio || value.blob || value.photo || value.pendingPhoto || value.pendingAnswer || value.removedPhoto));
  }

  async function selectSlot(id,action) {
    if (slots.has(id)) return {key:slots.get(id)};
    const name='pomnu:slot:'+id;
    let key,initial;
    if (action==='get') {
      let preferred;
      try {preferred=sessionStorage.getItem(name);} catch {}
      const keys=(await requestDraft('keys')).filter(k=>k===id || (Array.isArray(k) && k[0]===id));
      keys.reverse().sort((a,b)=>Number(JSON.stringify(b)===preferred)-Number(JSON.stringify(a)===preferred));
      for (const candidate of keys) {
        // Ранее пустые поля тоже сохранялись. Не даём им скрыть запись из другой вкладки.
        const release=await claim(candidate);
        if (!release) continue;
        try {
          const saved=await requestDraft('get',candidate);
          if (hasContent(saved)) {
            key=candidate;
            initial=saved;
            break;
          }
        } finally {if (!key) release();}

      }
    } else if (action==='put') {
      key=[id,Date.now()+'-'+crypto.getRandomValues(new Uint32Array(4)).join('-')];
      if (!await claim(key)) throw Error('Черновик открыт в другой вкладке');
    }
    if (key) {
      slots.set(id,key);
      try {sessionStorage.setItem(name,JSON.stringify(key));} catch {}
    }
    return {key,initial};
  }

  // Сериализуем выбор ключа и запись, чтобы позднее событие ввода не вернуло удалённый текст.
  function draft(action,id,value) {
    if (action==='put' && !hasContent(value)) action='delete';
    const run=async()=>{
      const {key,initial}=await selectSlot(id,action);
      if (initial) return initial;
      if (key) return requestDraft(action,key,value);
    };
    const next=queue.then(run,run);
    queue=next.catch(()=>{});
    return next;
  }
  return {start, stop, cancel, draft, MAX_SECONDS};
})();
