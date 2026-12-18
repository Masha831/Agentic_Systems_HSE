/* Чистые функции. Упоминание не означает присутствие на фотографии. */
const PomnuTools = (() => {
  const years = text => [...new Set((text || '').match(/(?<!\d)(?:1[6-9]|20|21)\d{2}(?!\d)/g) || [])].map(Number);
  const ids = (src, events) => [...new Set([...(src.people || []),
    ...events.filter(ev => ev.src?.includes(src.id)).flatMap(ev => ev.people || [])])];

  function participants(people, sources, events, entries, narratorId) {
    return people.filter(p => !p.narrator && p.id !== narratorId).map(p => {
      const mentions = sources.filter(x => ids(x, events).includes(p.id));
      const versions = entries.filter(e => e.kind === 'version' && e.person === p.id);
      return {...p, mentions, versions, missing: mentions.filter(x => !versions.some(v => v.source === x.id))};
    }).filter(p => p.mentions.length).sort((a,b) => Number(!!b.missing.length) - Number(!!a.missing.length)
      || b.mentions.length - a.mentions.length);
  }

  function timeline(sources, events, birth, age) {
    const items = [];
    for (const ev of events) {
      const y = years(ev.date)[0] || Math.floor(ev.sort || 0);
      const src = sources.find(x => ev.src?.includes(x.id));
      if (src && y >= birth && y <= birth + 120 && y <= new Date().getFullYear())
        items.push({y, src, title: ev.title, date: ev.date || y});
    }
    for (const src of sources) {
      const y = years(src.text)[0];
      if (y >= birth && y <= birth + 120 && y <= new Date().getFullYear() && !items.some(it => it.src.id === src.id))
        items.push({y, src, title: src.q || 'Из разговора', date: y});
    }
    return items.sort((a,b) => Math.abs(a.y - birth - age) - Math.abs(b.y - birth - age));
  }

  function clues(sources, entries, people, events=[]) {
    const result = [];
    const versions = entries.filter(x => x.kind === 'version');
    const group = new Map();
    const tokens = t => new Set((t.toLowerCase().match(/[а-яёa-z]{5,}/g)||[]).map(s=>s.slice(0,5)));
    for (const x of sources) {
      const ys = years(x.text);
      const eventYears = [...new Set(events.filter(ev=>ev.src?.includes(x.id)).flatMap(ev=>years(ev.date)))];
      if (x.correction || ys.length > 1 || /\d{2,4}.{0,25}\b.*(?:нет,|точнее)/i.test(x.text))
        result.push({key:'fix:'+x.id, src:x, title:'Рассказчик уточняет дату?', question:'Какую дату стоит оставить и по какой детали её можно проверить?', note:x.correction});
      const words = tokens(x.text);
      const neighbors = [...versions.filter(v => v.source === x.id), ...sources.filter(y => {
        if (y.id >= x.id) return false;
        const shared = [...tokens(y.text)].filter(w => words.has(w)).length;
        return shared >= 2 || (shared && x.people?.some(pid => y.people?.includes(pid)));
      })];
      for (const y of neighbors) {
        const other = years(y.text);
        const pair = y.kind === 'version';
        const dates = pair && !ys.length ? eventYears : ys;
        const diff = dates.length && other.length && !dates.some(v => other.includes(v));
        if (diff || pair) {
          result.push({key:(pair?'version:':'date:')+x.id+':'+y.id, src:x, other:y,
            title:diff ? `Две даты · ${dates.join(' или ')} и ${other.join(' или ')}` : 'Один эпизод глазами двух людей',
            note:diff && !ys.length ? 'Первые даты взяты из хронологии. Они могут быть приблизительными.' : '',
            question:diff ? 'Это один эпизод или два разных события? Что помогает вспомнить год?' : 'О каких деталях ещё стоит спросить семью?'});
        }
      }
    }
    for (const p of people) {
      const name = (p.full || p.name).trim().split(' ')[0].toLowerCase();
      if (name.length < 3) continue;
      const match = group.get(name);
      if (match) result.push({key:'name:'+p.id+':'+match.id, title:'Похожие имена',
        question:`${match.name} (${match.role}) и ${p.name} (${p.role}) — разные люди?`,
        src:sources.find(x=>x.people?.includes(p.id)), other:sources.find(x=>x.people?.includes(match.id))});
      else group.set(name,p);
    }
    return result;
  }

  function gallery(story, sources, chapters, entries) {
    const photos = new Map();
    const add = p => { if (p?.src && !photos.has(p.src)) photos.set(p.src, {...p}); };
    add(story.cover);
    for (const s of sources) add(s.photo);
    for (const c of chapters) for (const b of c?.blocks || []) if (b.t === 'fig') add(b.img);
    for (const e of entries.filter(x => x.kind === 'photo')) {
      add({src:e.image});
      photos.get(e.image).present = e.present;
    }
    return [...photos.values()];
  }

  function offCamera(people, photos) {
    const checked = photos.filter(f=>Array.isArray(f.present));
    if (!checked.length) return [];
    return people.map(p=>({...p, seen:checked.filter(f=>f.present.includes(p.id)).length, total:checked.length}))
      .filter(p => p.mentions.length && p.seen * 4 <= p.total)
      .sort((a,b)=>b.mentions.length-a.mentions.length || a.seen-b.seen);
  }

  function scenes(sources) {
    return sources.map(src => {
      const text = src.text.trim();
      const idx = text.lastIndexOf('А через два года мы поженились.');
      if (src.id === 'src4' && idx > 0) return {src, start:text.slice(0,idx).trim(), end:text.slice(idx),
        prompt:'А вы бы продолжили знакомство?', choices:['Попросить адрес','Попрощаться на перроне','Договориться о встрече'], featured:true};
      const cuts = [...text.matchAll(/[.!?…][»”"]?\s+|[,;]\s+|\s+[—–]\s+/gu)].map(m=>m.index+m[0].length);
      const cut = cuts.filter(n=>n>5 && n<text.length-4).pop();
      if (cut) return {src, start:text.slice(0,cut).trim(), end:text.slice(cut).trim(), prompt:'Как бы вы поступили? Что, по-вашему, было дальше?'};
      return {src, start:src.q || 'Момент из семейной истории', end:text, prompt:'Как бы вы ответили на месте рассказчика?', question:true};
    }).sort((a,b)=>Number(!!b.featured)-Number(!!a.featured));
  }
  return {participants, timeline, clues, gallery, offCamera, scenes, years};
})();
if (typeof module !== 'undefined') module.exports = PomnuTools;
