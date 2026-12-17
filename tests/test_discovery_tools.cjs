const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../frontend/assets/discovery-tools.js');
const seed = require('../backend/app/seed.json');
const rows = dict => Object.entries(dict).filter(([, x]) => x.story === 'move').map(([id,x]) => ({id, ...x}));
const sources = rows(seed.sources), people = rows(seed.people);
const events = seed.events.filter(x=>x.story==='move');
const version = {id:'v1', kind:'version', source:'src4', person:'viktor', text:'Мы познакомились в 1961 году.'};

test('Один второй голос закрывает только свой эпизод', () => {
  const cast = T.participants(people, sources, events, [version], 'anna');
  assert(!cast.find(p=>p.id==='anna'));
  const v = cast.find(p=>p.id==='viktor');
  assert(v.mentions.some(x=>x.id==='src4'));
  assert(!v.missing.some(x=>x.id==='src4'));
  assert.equal(v.missing.length, v.mentions.length - 1);
});

test('Возраст считается по годам. Новая история работает без готовой хронологии', () => {
  assert.equal(T.timeline(sources, events, 1943, 19)[0].y, 1962);
  const newer = [{id:'new',text:'В 1999 мы поехали на море.'}];
  assert.equal(T.timeline(newer, [], 1979, 20)[0].src.id,'new');
  assert.deepEqual(T.timeline(newer, [], 2001, 20), []);
  assert.deepEqual(T.years('билет №21992007, 1942–1945'),[1942,1945]);
});

test('Сравнение опирается на событие с тем же источником и сохраняет обе версии', () => {
  const clues = T.clues(sources, [version], people, events);
  const comparison = clues.find(c=>c.other===version);
  assert.equal(comparison.src.id, 'src4');
  assert.match(comparison.title, /1962.*1961/);
  const noDates = {...version,text:'Мы только улыбнулись.'};
  const pair = T.clues(sources, [noDates], people, events).find(c=>c.other===noDates);
  assert.doesNotMatch(pair.title, /Две даты/);
});

test('Непроверенные фото не считаются, обложка и снимок из главы не дублируются', () => {
  const cover = {src:'a'};
  const photos = T.gallery({cover},[{photo:cover}],[{blocks:[{t:'fig',img:cover}]}],
    [{kind:'photo',image:'b',present:null}]);
  assert.equal(photos.length,2);
  const cast=[{id:'a',mentions:[1,2]},{id:'b',mentions:[1]}];
  assert.deepEqual(T.offCamera(cast, photos),[]);
  photos[0].present=['b'];
  assert.deepEqual(T.offCamera(cast,photos).map(p=>[p.id,p.total]),[['a',1]]);
  photos[1].present=[];
  assert.equal(T.offCamera(cast,photos)[0].total,2);
});

test('Развязка берётся из оригинала. Для краткого ответа сначала показываем вопрос', () => {
  const [intro]=T.scenes(sources);
  assert(!intro.start.includes('поженились'));
  assert.equal(intro.start+' '+intro.end,seed.sources.src4.text);
  const [full, short]=T.scenes([{id:'a',text:'Мы приехали на вокзал. Нас встретил дядя.'},
                               {id:'b',q:'Кто был рядом?',text:'Маша'}]);
  assert.equal(full.end,'Нас встретил дядя.');
  assert.equal(short.start,'Кто был рядом?');
  assert.equal(short.end,'Маша');
});
