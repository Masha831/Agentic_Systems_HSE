/* Одна обложка на архив. Для названия используем только содержимое этого проекта. */
const Memoir = (() => {
  // The reader and contents share one order. Example stories have their own pagination.
  const isPersonal = s => s.id!=='move' && s.id!=='baikal';
  function bookChapters(state,personal) {
    return state.stories.filter(s=>isPersonal(s)===personal).flatMap(s=>
      s.chapters.filter(id=>state.chapters[id]).map(id=>({s,id,ch:state.chapters[id]})));
  }

  function title(stories, chapters, sources) {
    const active = stories.filter(s=>s.chapters.length || sources.some(x=>x.story===s.id && !x.intro));
    const text = [...active.map(s=>s.title), ...chapters.map(c=>c.title),
      ...sources.filter(x=>!x.intro).map(x=>x.text)].join(' ').toLowerCase();
    const family = /бабуш|дедуш|родител|семь[яиюе]|мам[аеыу]|пап[аеыу]|сестр|брат/.test(text);
    const road = active.some(s=>s.type==='travel') || /переех|ездил|дорог[аиу]|поездк|уеха|отъезд|путешеств/.test(text);
    if (family && road) return 'Дорога домой';
    if (/детств|школ[ауеы]|каникул/.test(text)) return 'Когда мы были маленькими';
    if (/влюб|свадьб|любовь/.test(text)) return 'Как мы встретились';
    if (road) return 'Места, где мы были';
    if (family) return 'Голоса родных';
    if (chapters.length===1 && chapters[0].title.length<=26) return chapters[0].title;
    return 'Истории нашей семьи';
  }

  function dailyPhoto(images, date = new Date()) {
    // Меняем снимок по местной календарной дате, независимо от часового пояса и переходов времени.
    const day = Math.floor(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000);
    const unique = [...new Set(images.map(p=>p?.src).filter(Boolean))].sort();
    const own = unique.filter(src=>/^\/media\/[a-f\d]{32}\.(jpg|png|webp)$/i.test(src));
    const demo = unique.filter(src=>/^assets\/img\/[\w.-]+\.(jpg|png|webp)$/i.test(src));
    const pool = own.length ? own : [null,...demo];
    return pool[day % pool.length];
  }

  // Ждём паузу в распознавании. При непрерывной речи смотрим срез раз в 10 секунд.
  // Провайдер может прислать первый final только после остановки микрофона.
  function listen(ask, show) {
    let timer, closed=false, busy=false, last='', latest='', next=0, started=0;
    const schedule=()=>{
      clearTimeout(timer);
      if (closed || busy || latest===last || latest.split(/\s+/).length<4) return;
      const now=Date.now();
      started ||= now;
      timer=setTimeout(run,Math.max(0, next-now, Math.min(1100,started+10000-now)));
    };
    async function run() {
      busy=true; started=0; last=latest; next=Date.now()+10000;
      try {
        const cue=await ask(last.slice(-8000));
        if (!closed) show(cue);
      } catch { /* Не мешаем локальной записи при недоступном анализе. */ }
      finally { busy=false; schedule(); }
    }
    return {
      receive(text) {
        const value=text.trim();
        if (value===latest) return;
        latest=value; schedule();
      },
      close() { closed=true; clearTimeout(timer); }
    };
  }
  // File can have an empty MIME type on mobile. Never use arbitrary filenames as extensions.
  function audioExt(blob) {
    const suffix = blob?.name?.match(/\.(webm|ogg|wav|mp3|m4a|mp4)$/i);
    if (suffix) return suffix[1].toLowerCase();
    const type = blob?.type?.split(';')[0].trim().toLowerCase();
    return new Map([['audio/mpeg','mp3'],['audio/mp3','mp3'],['audio/ogg','ogg'],
      ['audio/mp4','m4a'],['audio/x-m4a','m4a'],['audio/wav','wav'],['audio/x-wav','wav'],
      ['audio/webm','webm'],['video/webm','webm'],['video/mp4','mp4']]).get(type);
  }
  function downloadAudio(audio, blob, blobUrl) {
    if (blob && blobUrl?.startsWith('blob:')) {
      return {href:blobUrl, name:'Помню-запись.'+(audioExt(blob) || 'webm')};
    }
    const match = /^\/media\/([a-f0-9]{32})\.(webm|ogg|wav|mp3|m4a|mp4)$/i.exec(audio);
    return match ? {href:audio, name:`Помню-${match[1].slice(0,8)}.${match[2]}`} : null;
  }
  // Поиск работает в памяти вкладки без отправки запроса на сервер.
  function search(state, query) {
    const fold = text => text.toLowerCase().replaceAll('ё','е');
    const words = fold(query.trim()).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const hits = [];
    const books = new Map(state.stories.map(s=>[s.id,s]));
    function add(kind,id,sid,label,content,tags='') {
      const story = books.get(sid);
      if (!story) return;
      const body = (content || '').replace(/\[\[(?:p|l):[^|\]]+\|([^\]]+)\]\]/g,'$1').replace(/\s+/g,' ').trim();
      const key = fold(label || ''), text = fold(body);
      if (!words.every(w=>key.includes(w)||text.includes(w)||tags.includes(w))) return;
      const match = words.find(w=>text.includes(w));
      // Оставляем фрагмент с целыми словами, если совпадение не внутри очень длинного слова.
      const at = match ? text.indexOf(match) : 0;
      const start = Math.max(0,at-36);
      const left = start ? Math.max(start-18,body.lastIndexOf(' ',start)+1) : 0;
      const end = left+118;
      const lastSpace = body.lastIndexOf(' ',end);
      const right = body.length<=end ? body.length :
        Math.max(at+(match?.length||0),lastSpace>=end-20 ? lastSpace : end);
      const snippet = (left?'…':'') + body.slice(left,right).trim() + (body.length>right?'…':'');
      hits.push({kind,id,sid,story:story.title,label,snippet,rank:words.every(w=>key.includes(w))?0:1});
    }
    for (const [id,c] of Object.entries(state.chapters)) {
      const paragraphs = c.blocks.filter(b=>b.t==='p').map(b=>b.text).join(' ');
      const caption = b=>b.t==='fig' ? b.caption || b.img?.alt :
        b.t==='quote' && paragraphs.includes(b.text) ? '' : b.text;
      add('chapter',id,c.story,c.title,c.blocks.map(caption).filter(Boolean).join(' '),
        c.blocks.some(b=>b.t==='fig')?'фото':'');
    }
    for (const [kind,records] of [['person',state.people],['place',state.places]]) {
      for (const [id,p] of Object.entries(records)) {
        add(kind,id,p.story,p.name,[p.role, p.full!==p.name?p.full:'', ...(p.aka||[]),p.note].filter(Boolean).join(' · '));
      }
    }
    for (const [id,x] of Object.entries(state.sources)) {
      if (x.intro) continue;
      const label=[x.audio?'Аудиозапись':'Ответ', x.photo?'Фото':'',x.date].filter(Boolean).join(' · ');
      add('source',id,x.story,label,x.text);
    }
    for (const s of state.stories) {
      if (s.title===state.chapters[s.chapters[0]]?.title && !words.some(w=>fold(s.narrator || '').includes(w))) continue;
      add('story',s.id,s.id,s.title,s.narrator);
    }
    return hits.sort((a,b)=>a.rank-b.rank);
  }

  // Нумерация относится только к подписи. Карточки всегда открываются по id.
  // A label describes the owner relative to the target. Positive offsets point down.
  function familyGraph(people) {
    const kinds=[
      ['parent',1,'мать мама отец папа родитель отчим мачеха'],
      ['parent',-1,'сын дочь ребенок пасынок падчерица'],
      ['partner',0,'муж жена супруг супруга'],
      ['sibling',0,'брат сестра'],
      ['relative',2,'бабушка дед дедушка'],['relative',-2,'внук внучка'],
      ['relative',3,'прабабушка прадед прадедушка'],['relative',-3,'правнук правнучка'],
      ['relative',1,'дядя тетя тетка'],['relative',-1,'племянник племянница']
    ];
    const lookup=new Map();
    for(const [type,delta,words] of kinds) for(const word of words.split(' ')) lookup.set(word,{type,delta});
    function relation(text,role=false) {
      const value=String(text||'').trim().toLowerCase().replaceAll('ё','е')
        .replace(/^(?:(?:старш|младш|родн|сводн)(?:ий|ая|ой)\s+)+/u,'');
      if (/\?|^(?:[а-я]+)\s+(?:мамы|папы|матери|отца|сестры|брата|жены|мужа|бабушки|дедушки|тети|дяди)(?:\s|$)/u.test(value)) return;
      const head=role?value.split(/[,;(]/)[0].trim().replace(/ рассказчи(?:ка|цы)$/u,''):value.match(/^[а-я]+/u)?.[0];
      return lookup.get(head);
    }
    const byId=new Map(people.map(p=>[p.id,p])), pairs=new Map(), groups=new Map();
    for(const p of people) groups.set(p.id,new Map([[p.id,0]]));
    function add(p,to,label,priority) {
      if(p.id===to || !byId.has(to) || byId.get(to).story!==p.story) return;
      const key=JSON.stringify([p.id,to].sort()), old=pairs.get(key);
      if(old && old.priority>priority) return;
      const rel=relation(label,priority===0);
      if(!rel && priority<2) return;
      const edge=rel && {from:rel.delta<0?to:p.id,to:rel.delta<0?p.id:to,
        delta:Math.abs(rel.delta),type:rel.type,label};
      pairs.set(key,{priority,edge});
    }
    const narrators=new Map();
    for(const p of people) {
      if(p.narrator) narrators.set(p.story,narrators.has(p.story)?null:p.id);
      for(const link of p.links||[]) add(p,link.to,link.label,link.edited?2:1);
    }
    for(const p of people) if(!p.narrator && narrators.get(p.story))
      add(p,narrators.get(p.story),p.role,0);
    const candidates=[...pairs.values()].filter(x=>x.edge).sort((a,b)=>
      b.priority-a.priority || Number(a.edge.type==='relative')-Number(b.edge.type==='relative'));
    const edges=[];
    for(const {edge} of candidates) {
      const {from,to,delta,type}=edge;
      const a=groups.get(from), b=groups.get(to);
      const shift=a.get(from)+delta-b.get(to);
      if(a===b) {
        if(shift || type==='relative') continue;
      } else {
        for(const [id,y] of b) { a.set(id,y+shift); groups.set(id,a); }
      }
      edges.push(edge);
    }
    const families=[],others=[];
    for(const group of new Set(groups.values())) {
      if(group.size===1) { others.push(byId.get(group.keys().next().value)); continue; }
      const links=edges.filter(e=>group.has(e.from));
      const levels=[...new Set(group.values())].sort((a,b)=>a-b);
      const rows=levels.map(y=>{
        const row=people.filter(p=>group.get(p.id)===y);
        const paired=new Set(links.filter(e=>e.type==='partner').flatMap(e=>[e.from,e.to]));
        row.sort((a,b)=>Number(paired.has(a.id))-Number(paired.has(b.id)));
        // Place partners next to each other without treating spouses as parents.
        const ordered=[], used=new Set();
        for(const p of row) {
          if(used.has(p.id)) continue;
          ordered.push(p); used.add(p.id);
          const pair=links.find(e=>e.type==='partner' && (e.from===p.id || e.to===p.id));
          const partner=pair && byId.get(pair.from===p.id?pair.to:pair.from);
          if(partner && !used.has(partner.id)) { ordered.push(partner); used.add(partner.id); }
        }
        return ordered;
      });
      families.push({rows,links});
    }
    return {families,others};
  }

  // Exact point on the connecting curve keeps twigs attached at any width.
  function onCurve(t,p0,p1,p2,p3) {
    const u=1-t;
    const at=k=>u**3*p0[k]+3*u*u*t*p1[k]+3*u*t*t*p2[k]+t**3*p3[k];
    return {x:at(0),y:at(1)};
  }
  function twig(t,side,scale,...points) {
    return {...onCurve(t,...points),side,scale};
  }

  // Aunts and uncles are on a side branch. The junctions are points on
  // the trunk, never people or inferred parent relationships.
  function collateralLayout(older,younger,links) {
    const pos=new Map(), lines=[], sprigs=[];
    const step=184;
    const extraLeft=Math.max(0,older.length-1)*step;
    const extraRight=Math.max(0,younger.length-2)*step;
    const width=520+extraLeft+extraRight;
    const base={x:260+extraLeft,joint:338};
    const fork={x:base.x+(younger.length===1?28:56)+extraRight/2,y:216};
    const side={x:96+extraLeft/2,y:238};
    const relatives=links.filter(e=>e.type==='relative');
    const members=[...new Set(relatives.flatMap(e=>[e.from,e.to]))];
    function fan(row,center,y,joint) {
      const spacing=row.length===2 ? 216 : step;
      for(const [i,p] of row.entries()) {
        const x=center+(i-(row.length-1)/2)*spacing;
        pos.set(p.id,{x,y});

        const edges=links.filter(e=>e.from===p.id || e.to===p.id);
        const siblings=edges.filter(e=>e.type==='sibling');
        const ids=(siblings.length?siblings:edges).flatMap(e=>[e.from,e.to]);
        // A pair branches into the sides of the portraits. Wider rows
        // branch below the captions so no stroke runs through a name.
        const d=row.length===2
          ? `M${center} ${joint} C${center} ${y+42} ${center} ${y+3} ${x} ${y}`
          : `M${center} ${joint} C${center} ${joint-36} ${x} ${joint-36} ${x} ${y+84}`;
        if(row===younger && row.length===2) {
          sprigs.push({...twig(.69,i?1:-1,i?.71:1,[center,joint],[center,y+42],[center,y+3],[x,y]),
            angle:i?-44:-52});
        }
        lines.push({type:siblings.length?'sibling':'relative',d,members:ids});
      }
    }
    if(younger.length===1) {
      const tip={x:base.x+144,y:100};
      pos.set(younger[0].id,tip);
      lines.push({type:'relative',members,
        d:`M${fork.x} ${fork.y} C${fork.x-6} 142 ${tip.x-92} 109 ${tip.x} ${tip.y}`});
    } else fan(younger,fork.x,82,fork.y);
    const start=[base.x,base.joint];
    const left=older.length===1
      ? [start,[base.x-10,273],[side.x+94,side.y],[side.x,side.y]]
      : [start,[base.x-48,314],[side.x+62,367],[side.x,324]];
    const right=[start,[base.x+4,276],[fork.x,288],[fork.x,fork.y]];
    if(older.length===1) {
      pos.set(older[0].id,side);
      sprigs.push({x:side.x-17,y:side.y-14,side:-1,scale:1.28,angle:-7},
        {...twig(.44,-1,.95,...left),angle:-49});
    } else fan(older,side.x,186,324);
    const curve=([a,b,c,d])=>`M${a.join(' ')} C${b.join(' ')} ${c.join(' ')} ${d.join(' ')}`;
    lines.push({type:'relative',members,d:curve(left)},{type:'stem',members,d:curve(right)});
    sprigs.push({...twig(.52,1,1.14,...right),shape:'perch'});
    base.left=onCurve(.25,...left);
    base.right=onCurve(.25,...right);
    return {width,height:478,pos,lines,sprigs,bases:[base],small:width===520};
  }

  // Position the oldest generation at the roots. A couple shares space,
  // but shares a branch only when both parent links actually exist.
  function familyLayout({rows,links}) {
    if(rows.length===2 && links.every(e=>e.type==='sibling' || (e.type==='relative' && e.delta===1)))
      return collateralLayout(rows[0],rows[1],links);
    const small=rows.length<=2 && rows.every(row=>row.length<=3);
    // Leave room for wrapped names when three portraits share a phone screen.
    const threeAcross=small && rows.some(row=>row.length===3);
    const slot=small?176:126, gap=small?22:16, step=threeAcross?260:small?208:166;
    const units=[], owner=new Map(), pos=new Map();
    rows.forEach((row,level)=>{
      for(const p of row) {
        if(owner.has(p.id)) continue;
        const partner=row.find(q=>!owner.has(q.id) && links.some(e=>e.type==='partner' &&
          ((e.from===p.id && e.to===q.id)||(e.to===p.id && e.from===q.id))));
        const unit={members:partner?[p,partner]:[p],level,children:[]};
        units.push(unit);
        unit.members.forEach(m=>owner.set(m.id,unit));
      }
    });
    const roots=[];
    for(const unit of units) {
      const incoming=links.filter(e=>owner.get(e.to)===unit && owner.get(e.from).level<unit.level);
      const anchor=incoming.find(e=>e.type==='parent') || incoming[0];
      if(anchor) owner.get(anchor.from).children.push(unit);
      else roots.push(unit);
    }
    const span=list=>list.reduce((sum,u)=>sum+u.width+gap,0)-gap;
    for(const u of [...units].reverse()) u.width=Math.max(slot*u.members.length,span(u.children));
    const siblingsAtBase=rows[0].length===2 && links.some(e=>e.type==='sibling' &&
      owner.get(e.from).level===0 && owner.get(e.to).level===0);
    const breadth=small && siblingsAtBase ? Math.max(...rows.map(r=>r.length))*slot : span(roots);
    const width=Math.max(small?520:300,breadth+(small?110:28));
    const yAt=level=>(small?96:70)+(rows.length-1-level)*step;
    function place(list,left) {
      for(const u of list) {
        const center=left+u.width/2;
        u.members.forEach((p,i)=>pos.set(p.id,{x:center+slot*(i-(u.members.length-1)/2),y:yAt(u.level)}));
        place(u.children,center-span(u.children)/2);
        left+=u.width+gap;
      }
    }
    place(roots,(width-span(roots))/2);
    if(small && siblingsAtBase) {
      for(const row of rows) {
        const shift=width/2-row.reduce((sum,p)=>sum+pos.get(p.id).x,0)/row.length;
        for(const p of row) pos.get(p.id).x+=shift;
      }
      rows[0].forEach((p,i)=>{pos.get(p.id).x=width/2+(i-.5)*slot;});
    }
    if(small && rows[0].length===1) pos.get(rows[0][0].id).x=width/2;

    const lines=[], forks=new Map(), sprigs=[];
    const add=(type,d,members)=>lines.push({type,d,members});
    for(const e of links) {
      const a=pos.get(e.from),b=pos.get(e.to);
      if(e.type==='parent') {
        const parents=owner.get(e.from).members;
        const both=parents.length===2 && parents.every(p=>links.some(l=>l.type==='parent' && l.to===e.to && l.from===p.id));
        if(both && parents[1].id===e.from) continue;
        const key=JSON.stringify([e.from,both,b.y]);
        if(!forks.has(key)) forks.set(key,{x:both?a.x+slot/2:a.x,y:a.y,
          ids:both?parents.map(p=>p.id):[e.from],children:[]});
        forks.get(key).children.push({...b,id:e.to});
        continue;
      }
      if(e.type==='sibling' && links.some(l=>l.type==='parent' && l.to===e.from &&
        links.some(k=>k.type==='parent' && k.from===l.from && k.to===e.to))) continue;
      const mid=(a.x+b.x)/2;
      if(e.type==='relative') {
        // Wind sideways into the relative's medallion rather than drawing a parental fork.
        const side=b.x<a.x?-1:1, bend=b.x+side*(small?89:57);
        add(e.type,`M${a.x} ${a.y} C${a.x-side*12} ${a.y-88} ${bend} ${b.y+135} ${bend} ${b.y+62} Q${bend} ${b.y+9} ${b.x} ${b.y}`,[e.from,e.to]);
        sprigs.push({x:bend,y:b.y+62,side,scale:small?1:.54});
        if(small && Math.abs(a.x-b.x)>80) sprigs.push(twig(.31,-side,1.15,[a.x,a.y],[a.x-side*12,a.y-88],[bend,b.y+135],[bend,b.y+62]));
      } else if(siblingsAtBase && e.type==='sibling' && owner.get(e.from).level===0) {
        const fork=pt=>`M${pt.x} ${pt.y} C${mid} ${pt.y+5} ${mid} ${pt.y+50} ${mid} ${pt.y+78}`;
        add(e.type,fork(a)+fork(b),[e.from,e.to]);
      } else if(e.type==='partner' && Math.abs(a.x-b.x)===slot) {
        add(e.type,`M${a.x} ${a.y} Q${mid} ${a.y+17} ${b.x} ${b.y}`,[e.from,e.to]);
      } else {
        const lift=Math.abs(a.x-b.x)>slot+gap?66:43;
        add(e.type,`M${a.x} ${a.y} C${a.x} ${a.y-lift} ${b.x} ${b.y-lift} ${b.x} ${b.y}`,[e.from,e.to]);
        sprigs.push({x:mid,y:a.y-lift*.75,side:1,scale:.68});
      }
    }
    let perched=false;
    for(const {x,y,ids,children} of forks.values()) {
      const joint=y-40;
      add('stem',`M${x} ${y+8} C${x-4} ${y-13} ${x+5} ${y-24} ${x} ${joint}`,[...ids,...children.map(p=>p.id)]);
      for(const p of children) {
        const side=p.x<x?-1:1, dx=p.x-x, end=p.y+(threeAcross?92:78);
        const x1=x+dx*.14, x2=p.x-side*14;
        add('parent',`M${x} ${joint+2} C${x1} ${joint-31} ${x2} ${end+42} ${p.x} ${end}`,[...ids,p.id]);
        if(Math.abs(dx)>42) {
          const perch=!perched && Math.abs(dx)>300 && y===yAt(0);
          const detail=twig(.5,side,Math.abs(dx)>200?.83:.49,
            [x,joint+2],[x1,joint-31],[x2,end+42],[p.x,end]);
          if(perch) { detail.shape='bird'; perched=true; }
          else detail.angle=-27;
          sprigs.push(detail);
        }
      }
    }
    // Only the bottom generation gets roots. A separate root never creates a link.
    const bases=siblingsAtBase?[{x:rows[0].reduce((v,p)=>v+pos.get(p.id).x,0)/2,y:yAt(0),pair:true,siblings:true}]:units.filter(u=>u.level===0).map(u=>{
      const x=u.members.reduce((v,p)=>v+pos.get(p.id).x,0)/u.members.length;
      return {x,y:yAt(0),pair:u.members.length===2};
    });
    const below=threeAcross?224:small?193:bases.some(b=>!b.pair || b.siblings)?188:138;
    return {width,height:yAt(0)+below,pos,lines,sprigs,bases,small};
  }

  function treeNames(people, initials) {
    const seen=new Map(), names=new Map();
    for (const p of people) {
      const badge=initials(p);
      const group=seen.get(badge)||[];
      group.push(p);
      seen.set(badge,group);
    }
    for (const [badge,group] of seen) group.forEach((p,i)=>{
      const suffix=group.length>1?String(i+1):'';
      const sameName=group.filter(other=>other.name.trim().toLowerCase()===p.name.trim().toLowerCase());
      const hint=p.narrator?'Рассказчик':p.role || '';
      const name=sameName.length>1?p.name+' · '+(sameName.indexOf(p)+1):p.name;
      names.set(p.id,{name,badge:badge+suffix,hint,aria:[name,hint].filter(Boolean).join(' · ')});
    });
    return names;
  }

  // Не угадываем обратную степень родства. Показываем точную подпись в карточке автора связи.
  function connections(people,id) {
    const byId=new Map(people.map(p=>[p.id,p]));
    const owner=byId.get(id);
    if (!owner) return [];
    const rows=[], direct=new Set();
    (owner.links||[]).forEach((link,index)=>{
      const target=byId.get(link.to);
      if (!target || target===owner || target.story!==owner.story) return;
      direct.add(target.id);
      rows.push({other:target,link,index,incoming:false});
    });
    for (const other of people) {
      if (other===owner || other.story!==owner.story || direct.has(other.id)) continue;
      for (const link of other.links||[]) {
        if (link.to===id) rows.push({other,link,incoming:true});
      }
    }
    return rows;
  }

  // Правка остаётся только в текущей вкладке. Сервер получает её по кнопке «Сохранить».
  function chapterDrafts(storage=()=>window.sessionStorage) {
    const fallback=new Map();
    const key=id=>'pomnu:chapter:v1:'+(globalThis.POMNU?.user?.drafts||'')+id;
    function read(id) {
      if (fallback.has(id)) return fallback.get(id);
      try {
        const d=JSON.parse(storage().getItem(key(id)));
        if (d && typeof d.field==='string' && (d.field==='title' || /^(0|[1-9]\d*)$/.test(d.field)) &&
            typeof d.base==='string' && typeof d.value==='string') return d;
      } catch { /* Хранилище может быть отключено. */ }
      return null;
    }
    function write(id,draft) {
      fallback.set(id,draft);
      try {
        if (draft) storage().setItem(key(id),JSON.stringify(draft));
        else storage().removeItem(key(id));
        fallback.delete(id);
        return true;
      } catch { return false; }
    }
    function remember(id,field,base,value) {
      return write(id,value===base ? null : {field,base,value});
    }
    function clear(id,expected) {
      const d=read(id);
      if (expected && (d?.field!==expected.field || d?.value!==expected.value || d?.base!==expected.base)) return;
      write(id,null);
    }
    return {read,remember,clear,volatile:()=>[...fallback.values()].some(Boolean)};
  }

  function photoError(file) {
    if (!file?.size) return 'Выберите непустой снимок';
    if (file.size>10*1024*1024) return 'Выберите снимок до 10 МБ';
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) &&
        !(!file.type && /\.(jpe?g|png|webp)$/i.test(file.name))) return 'Выберите JPEG, PNG или WebP';
    return '';
  }

  return {isPersonal,bookChapters,photoError,title,dailyPhoto,listen,search,audioExt,downloadAudio,familyGraph,familyLayout,treeNames,connections,chapterDrafts};
})();
if (typeof module !== 'undefined') module.exports = Memoir;
