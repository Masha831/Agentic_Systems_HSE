const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const memoir = require('../frontend/assets/memoir');

test('daily photo stays fixed, cycles through unique uploads, ignores external URLs', () => {
  const photos = ['a','b','a'].map(id=>({src:'/media/'+id.repeat(32)+'.jpg'}));
  const images = [...photos,{src:'https://example.org/a.jpg'},{src:'assets/img/demo.jpg'}];
  const at = (d,h) => memoir.dailyPhoto(images,new Date(2026,11,d,h));
  assert.equal(at(17,1),at(17,23));
  assert.notEqual(at(17,23),at(18,1));
  assert.equal(at(17,23),at(19,1));
  assert.ok([photos[0].src,photos[1].src].includes(at(17,1)));
  assert.equal(memoir.dailyPhoto([]),null);
});

test('the theme of another story can change the book title',()=>{
  const stories=[{id:'1',chapters:[],type:'family',title:'Бабушка'}];
  const sources=[{story:'1',text:'Летом пекли пироги.'}];
  assert.equal(memoir.title(stories,[],sources),'Голоса родных');
  assert.equal(memoir.title(stories,[{title:'Поездка в Кострому'}],sources),'Дорога домой');
});

test('pause requests coalesce and do not update a cancelled recording',async()=>{
  let pending, resolve;
  const ctx={module:{}, setTimeout:fn=>{pending=fn;return 1;}, clearTimeout:()=>{pending=null;}};
  vm.runInNewContext(fs.readFileSync('frontend/assets/memoir.js','utf8'),ctx);
  const calls=[],results=[];
  const stream=ctx.module.exports.listen(text=>{calls.push(text);return new Promise(done=>{resolve=done;});},hint=>results.push(hint));
  stream.receive('Жила');
  assert.equal(pending,null);
  stream.receive('Жила на даче у бабушки');
  stream.receive('Жила на даче у бабушки Анны');
  const first=pending();
  stream.receive('Жила на даче у бабушки Анны летом');
  assert.deepEqual(calls,['Жила на даче у бабушки Анны']);
  resolve('one'); await first;
  const second=pending();
  stream.close(); resolve('two'); await second;
  assert.deepEqual(results,['one']);
  assert.equal(pending,null);
});

const book = {
  stories:[{id:'one',title:'Каникулы',narrator:'Я',chapters:['c']}],
  chapters:{c:{story:'one',title:'Дача',blocks:[{text:'Поехали с [[p:secret_id|Лёшей]] в Москву.'}]}},
  people:{alex:{story:'one',name:'Алексей',aka:['Лёша']}},
  places:{home:{story:'one',name:'Москва',role:'Дом детства'}},
  sources:{s:{story:'one',audio:'/media/test.wav',photo:{},date:'03.05',text:'Лёша вспомнил 1964 год.'},
           intro:{story:'one',intro:true,text:'Фраза из знакомства'}}
};

test('book search handles aliases, different cases and ё, suppresses markup and introduction',()=>{
  assert.deepEqual(memoir.search(book,'  ЛеШа ').map(x=>x.kind),['person','source']);
  assert.equal(memoir.search(book,'москв детств')[0].id,'home');
  assert.equal(memoir.search(book,'дача леш')[0].snippet,'Поехали с Лёшей в Москву.');
  for (const q of ['secret_id','знакомства','  ','[]']) assert.deepEqual(memoir.search(book,q),[]);
});
test('recording is discoverable by date, audio, photo or original words',()=>{
  for (const q of ['аудио','фото','03.05','1964 вспомнил']) assert.equal(memoir.search(book,q)[0].id,'s');
});
test('search finds a picture added directly to a chapter without a caption',()=>{
  const c={...book.chapters.c,blocks:[{t:'fig',img:{alt:'Волга'}}]};
  assert.equal(memoir.search({...book,chapters:{c}},'фото волга')[0].id,'c');
});
test('short paragraphs are not repeated in results when the chapter pulls out a quote',()=>{
  const text='Однажды на берегу мы нашли ракушку';
  const c={...book.chapters.c,blocks:[{t:'p',text},{t:'quote',text}]};
  assert.equal(memoir.search({...book,chapters:{c}},'ракушку')[0].snippet,text);
});
test('audio export only offers stored recordings and locally recorded blobs',()=>{
  const href='/media/'+'a'.repeat(32)+'.wav';
  assert.deepEqual(memoir.downloadAudio(href),{href,name:'Помню-aaaaaaaa.wav'});
  assert.equal(memoir.downloadAudio(href,{type:'audio/mp4;codecs=aac'},'blob:local').name,'Помню-запись.m4a');
  for (const url of [null,'https://external.invalid/audio.mp3','javascript:alert(1)','/media/../report.wav',href+'.html']) {
    assert.equal(memoir.downloadAudio(url),null);
  }
});
test('file imports support empty MIME on phones, reject unknown formats',()=>{
  assert.equal(memoir.audioExt({type:'',name:'Запись.M4A'}),'m4a');
  assert.equal(memoir.audioExt({type:'audio/ogg;codecs=opus'}),'ogg');
  assert.equal(memoir.audioExt({type:'audio/x-wav'}),'wav');
  assert.equal(memoir.audioExt({name:'Снимок.jpg',type:'image/jpeg'}),undefined);
});

test('tree keeps namesakes distinct across pages and leaves different full names intact',()=>{
  const people=Array.from({length:11},(_,i)=>({id:String(i),name:'Анна',role:'Сестра'}));
  people.push({id:'a',name:'Алиса',role:'Дочь'});
  const names=memoir.treeNames(people,p=>p.name[0]);
  assert.equal(new Set([...names.values()].map(x=>x.aria)).size,12);
  assert.equal(new Set([...names.values()].map(x=>x.badge)).size,12);
  assert.equal(names.get('a').name,'Алиса');
  assert.equal(people[0].name,'Анна');
});

test('one-sided relationship is readable both ways without inventing a reverse label',()=>{
  const anna={story:'s',id:'a',links:[{to:'a'},{to:'missing'},{to:'b',label:'Мама Бориса',src:'src1'}]};
  const people=[anna,{story:'s',id:'b'},{story:'other',id:'c',links:[{to:'b'}]}];
  const [forward]=memoir.connections(people,'a');
  assert.equal(forward.index,2);
  assert.equal(forward.other.id,'b');
  assert.equal(forward.incoming,false);
  const reverse=memoir.connections(people,'b');
  assert.equal(reverse.length,1);
  assert.equal(reverse[0].incoming,true);
  assert.equal(reverse[0].other.id,'a');
  assert.deepEqual(reverse[0].link,anna.links[2]);
  assert.deepEqual(memoir.connections(people,'missing'),[]);
});

test('reciprocal links do not repeat cards or replace edited labels',()=>{
  const people=[{story:'s',id:'a',links:[{to:'b',label:'Сын'}]},
                {story:'s',id:'b',links:[{to:'a',label:'Отец',edited:true}]}];
  assert.deepEqual(memoir.connections(people,'b').map(row=>row.link.label),['Отец']);
});

test('family tree shows all namesakes on one page and keeps the correct ids',()=>{
  const story={id:'s',title:'Семья'};
  const people=Array.from({length:10},(_,i)=>({id:'p'+i,name:'Вера',role:'Роль '+i}));
  const window={},document={documentElement:{classList:{toggle(){}}},addEventListener(){},querySelectorAll:()=>[]};
  vm.runInNewContext(fs.readFileSync('frontend/assets/album.js','utf8'),{window,document,Memoir:memoir});
  const album=window.createAlbum({S:{stories:[story]},esc:String,icon:()=>'',initials:p=>p.name[0],
    storyPeople:()=>people,reduceMotion:{matches:true,addEventListener(){}}});
  const html=album.tree(story,'people');
  assert.equal((html.match(/class="kin-person"/g)||[]).length,10);
  assert.match(html,/data-id="p9" aria-label="Вера · 10 · Роль 9"/);
  assert.match(html,/class="kin-name">Вера · 10</);
  people.length=0;
  assert.match(album.tree(story),/Расскажите, кто входит в вашу семью/);
});

test('family graph keeps generations, spouses, namesakes and all stories distinct',()=>{
  const people=Array.from({length:12},(_,i)=>({id:String(i),story:'a',name:'Саша',
    links:i?[{to:String(i-1),label:'Дочь'}]:[]}));
  people[0].narrator=true;
  people.push({id:'partner',story:'a',role:'Муж, ровесник'},
    {id:'other',story:'b',links:[{to:'0',label:'Брат'}]},
    {id:'friend',story:'a',role:'Подруга'},{id:'unknown',story:'a',role:'Сестра?'});
  const {families,others}=memoir.familyGraph(people);
  assert.equal(families.length,1);
  assert.equal(families[0].rows.length,12);
  assert.equal(families[0].links.length,12);
  assert.deepEqual(families[0].rows[0].map(p=>p.id),['0','partner']);
  assert.deepEqual(others.map(p=>p.id),['other','friend','unknown']);
});

test('a corrected connection overrides the stale reciprocal label and role',()=>{
  const people=[{id:'a',story:'story',narrator:true,links:[{to:'b',label:'Дочь'}]},
    {id:'b',story:'story',role:'Мать',links:[{to:'a',label:'Подруга',edited:true}]}];
  assert.equal(memoir.familyGraph(people).others.length,2);
  people[1].links[0].label='Старшая сестра';
  const {rows,links}=memoir.familyGraph(people).families[0];
  assert.equal(rows.length,1);
  assert.equal(links[0].type,'sibling');
});

test('family layout joins only confirmed co-parents and keeps branches apart',()=>{
  const people=['a','b','c','d','e','f'].map(id=>({id,story:'x',links:[]}));
  people[0].links.push({to:'b',label:'Муж'},{to:'c',label:'Отец'},{to:'d',label:'Отец'});
  people[1].links.push({to:'c',label:'Мать'});
  people[2].links.push({to:'e',label:'Мать'},{to:'f',label:'Мать'});
  const {pos,lines}=memoir.familyLayout(memoir.familyGraph(people).families[0]);
  const x=id=>pos.get(id).x;
  assert.equal(x('c'),(x('e')+x('f'))/2);
  assert(x('d')>Math.max(x('e'),x('f')));
  const stems=lines.filter(l=>l.type==='stem');
  assert(stems.some(l=>l.d.startsWith('M'+(x('a')+x('b'))/2+' ')));
  assert(stems.some(l=>l.d.startsWith('M'+x('a')+' ')));
  assert.equal(lines.filter(l=>l.type==='parent').length,4);
});

test('family tree understands explicit narrator roles without guessing distant links',()=>{
  const {families,others}=memoir.familyGraph([
    {story:'a',id:'n',narrator:true},
    {story:'a',id:'u',role:'дядя рассказчицы'},
    {story:'a',id:'s',role:'сестра рассказчика'},
    {story:'a',id:'x',role:'дядя соседа'}
  ]);
  assert.deepEqual(families[0].rows.map(row=>row.map(p=>p.id)),[['u'],['n','s']]);
  assert.deepEqual(others.map(p=>p.id),['x']);
});

test('ink tree grows from the oldest generation and only draws recorded ties',()=>{
  const people=[
    {story:'x',id:'m',links:[{to:'s',label:'Сестра'},{to:'c',label:'Мама'}]},
    {story:'x',id:'s'}, {story:'x',id:'c'}, {story:'x',id:'stranger'}
  ];
  const tree=memoir.familyLayout(memoir.familyGraph(people).families[0]);
  assert.equal(tree.pos.get('m').y,tree.pos.get('s').y);
  assert(tree.pos.get('m').y>tree.pos.get('c').y);
  assert.equal(tree.pos.has('stranger'),false);
  assert.equal(tree.bases.length,1);
  assert.equal(tree.lines.some(l=>l.type==='partner'),false);
  assert.deepEqual(tree.lines.find(l=>l.type==='parent').members,['m','c']);
  assert(tree.lines.every(l=>/[CQ]/.test(l.d) && !l.d.includes('NaN')));
});

test('uncle sits off the trunk and sisters meet at a fork below their names',()=>{
  const {families}=memoir.familyGraph([
    {story:'a',id:'n',narrator:true},
    {story:'a',id:'u',role:'дядя рассказчицы'},
    {story:'a',id:'s',role:'сестра рассказчицы'}
  ]);
  const {pos,lines,bases}=memoir.familyLayout(families[0]);
  const uncle=pos.get('u'), n=pos.get('n'), s=pos.get('s');
  assert.equal(pos.size,3);
  assert.equal(n.y,s.y);
  assert(uncle.x<n.x && uncle.x<s.x && uncle.y>n.y);
  assert(uncle.x<bases[0].x && uncle.y<bases[0].joint);
  const sisters=lines.filter(l=>l.type==='sibling');
  assert.equal(sisters.length,2);
  assert.equal(sisters[0].d.split(' C')[0],sisters[1].d.split(' C')[0]);
  assert(Number(sisters[0].d.split(' ')[1])>n.y+95);
  assert(lines.every(l=>l.type!=='parent' && l.type!=='partner'));
  assert(lines.filter(l=>l.members.includes('u')).every(l=>l.members.includes('n') && !l.members.includes('s')));
});

test('aunts and nieces keep a continuous branch with one or several portraits',()=>{
  for(const count of [1,2,3]) {
    const family=memoir.familyGraph([
      {id:'n',story:'x',narrator:true},
      ...Array.from({length:count},(_,i)=>({id:'a'+i,story:'x',role:'тётя'})),
      ...Array.from({length:count-1},(_,i)=>({id:'s'+i,story:'x',role:'сестра'}))
    ]).families[0];
    const {pos,lines,width,height}=memoir.familyLayout(family);
    assert.equal(pos.size,count*2);
    for(const [id,p] of pos) {
      assert(p.x>=60 && p.x<=width-60 && p.y>=60 && p.y<=height-100);
      assert(lines.some(l=>l.members.includes(id)));
    }
    assert(lines.every(l=>!/(NaN|undefined)/.test(l.d)));
  }
});
