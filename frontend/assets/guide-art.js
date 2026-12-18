// Line drawings for the guide. Each plate also works as a standalone SVG.
'use strict';
window.guideArt = (()=>{
  const paper='#fffefa', ink='#35332f', grey='#ddd9d0';
  const repeat=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('');
  const group=(at,body)=>`<g transform="${at}">${body}</g>`;
  const path=(d,fill='none',w=1.75)=>`<path d="${d}" fill="${fill}" stroke-width="${w}"/>`;
  const circle=(x,y,r,fill=paper,w=1.65)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke-width="${w}"/>`;
  const rect=(x,y,w,h,r=2,fill=paper)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
  const fine=d=>path(d,'none',.93);
  const hatch=(x,y,n,h=6,dx=3)=>repeat(n,i=>fine(`M${x+dx*i} ${y}l-3 ${h+(i%3)*.6}`));
  const type=(x,y,text,size)=>`<text x="${x}" y="${y}" font-family="Georgia,serif" font-size="${size}" text-anchor="middle" fill="${ink}" stroke="none">${text}</text>`;
  const leaf=(x,y,a,k=1)=>group(`translate(${x} ${y}) rotate(${a}) scale(${k})`,path('M0 0Q-11-7 0-20Q9-9 0 0Z',paper,1.4)+fine('M0 2L0-15M0-7L-3-10M0-10L2-13'));
  const twig=path('M0 0Q13-11 19-45M12-17L1-31M16-29L31-38','none',1.4)+leaf(19,-44,17,.8)+leaf(3,-29,-32,.88)+leaf(29,-36,55,.8)+leaf(9,-11,72,.8);
  const star=(x,y,k=1)=>group(`translate(${x} ${y}) scale(${k})`,path('M0-10Q1-1 8 0Q1 1 0 10Q-1 1-8 0Q-1-1 0-10Z',ink,1));
  const pageLines=(x,y,n,width)=>repeat(n,i=>fine(`M${x} ${y+i*6}q${width*.4} ${i%2?-2:1} ${width-(i%3)*3} 0`));
  const shadow=`<g opacity=".46">${fine('M36 130Q70 129 111 130L165 130M61 134L100 133M112 134L148 133M26 131L31 131M172 129h7')}${hatch(66,130,25,2.4)}</g>`;
  const mic=path('M100 115C138 142 172 105 148 102C132 99 141 128 184 124','none',2.7)
    +path('M46 51L34 45M45 61L28 61M46 70L35 76M150 51L162 45M151 61L167 61M150 70L161 76')
    +path('M66 125Q67 118 92 118L94 99H104L106 118Q130 118 131 125V129H66Z',grey)
    +path('M68 124Q97 121 129 124M97 119V104')+hatch(74,125,17,3)
    +path('M63 55V71C63 114 133 114 133 71V55H127V70C127 106 69 106 69 70V55Z',grey)
    +rect(73,13,50,74,23)+path('M98 15Q121 16 121 41V63Q121 82 98 85Z',grey,.1)
    +repeat(6,i=>group(`translate(0 ${i*7})`,path(`M${i===0?82:76} 33H92Q96 35 92 36H${i===0?81:76}M${i===0?114:120} 33H104Q100 35 104 36H${i===0?115:120}`,ink,1.25)))
    +fine('M85 27Q98 12 111 27M90 27Q98 20 106 27M98 31V77M87 77Q98 87 109 77')
    +circle(66,61,6)+circle(130,61,6)+fine('M64 63L68 59M128 63L132 59');
  const bird=path('M-8 0L-6-12M6 0L4-11M-13 0h9M2 0h8')
    +path('M-14-19L-45-6L-43-12L-51-10L-30-25Z',ink)
    +path('M-35-21C-23-27-22-52 0-58C18-63 22-45 21-33Q23-12 4-8Q-18-4-35-21Z',paper)
    +path('M-32-17Q-9-44 7-31Q-6-6-32-17Z',grey,1.4)
    +path('M-18-43Q-3-67 16-52Q6-53 4-46Z',ink,1.1)
    +circle(11,-44,1.75,ink)+path('M21-42L32-39L21-37Z',ink)+fine('M-27-17L-9-27M-20-17L-4-26M-14-17L-6-21M15-34Q9-33 5-37M-40-15L-28-19');
  const birds=path('M19 95Q62 99 100 108Q145 116 183 95Q152 119 98 112Q49 100 19 95Z',ink,1)
    +group('translate(63 102)',bird)+group('translate(135 109) scale(-.83 .83)',bird)
    +path('M104 30L99 21M111 30L118 18M117 37L130 32')
    +group('translate(152 108) rotate(4) scale(.73)',twig)
    +group('translate(45 100) rotate(-109) scale(.68)',twig)+leaf(36,97,-44,.92);
  const book=path('M13 51L90 40L100 50L109 40L187 50L192 119Q142 110 108 124H91Q53 110 9 119Z',ink)
    +path('M17 49Q60 36 100 49Q142 33 183 48L187 113Q144 105 100 120Q56 104 13 113Z',grey)
    +path('M23 40Q65 25 100 48Q134 26 177 39L181 105Q136 94 100 118Q68 95 18 105Z',paper)
    +fine('M100 48V117M95 49L95 108M104 47L105 109M17 109Q54 101 86 113M120 110Q144 102 182 109')
    +repeat(7,i=>group(`translate(0 ${i*6.6})`,fine('M33 53Q57 48 82 58M118 58Q140 48 163 52')))
    +path('M54 102L52 129L60 122L66 130L67 104Z',ink)
    +group('translate(119 113) rotate(-42)',path('M0 0L14-5H97L100-2V4H14Z',grey)+path('M0 0L7-2V2ZM91-5V4H98V-5Z',ink)+fine('M14-5L16 0L14 4M16 0H90M86-5V4'))
    +group('translate(86 40) rotate(-62) scale(.64)',twig);
  const tree=path('M51 130Q91 128 94 104L98 42L104 41L107 104Q109 126 150 130L117 129L106 125L99 130L89 125L78 130Z',grey)
    +path('M96 106Q93 74 40 75Q77 70 96 89M104 99Q114 66 165 72Q123 75 105 109M98 67Q94 44 65 33M103 79Q113 47 143 36')
    +fine('M84 124Q100 118 100 82M105 106Q105 120 116 125M101 102L102 120M51 126L67 125')
    +[[38,76,-55],[157,74,45],[68,79,-44],[124,80,18],[62,39,-37],[137,40,38],[102,60,-14],[79,51,16],[47,84,-105],[154,78,115]].map(([x,y,a])=>group(`translate(${x} ${y}) rotate(${a}) scale(.6)`,twig)).join('')
    +[[46,74],[150,74],[70,38],[131,38],[100,67]].map(([x,y])=>group(`translate(${x} ${y})`,circle(0,0,15)+circle(0,-4,4.8,ink)+path('M-9 8C-7-1 7-1 9 8Q0 16-9 8Z',ink,1))).join('');
  const lamp=path('M66 122L39 67L80 27L85 33L48 69L74 120Z',grey)
    +fine('M45 68L84 31M47 74L67 118')+circle(45,68,6)+circle(45,68,2,ink)
    +path('M39 128Q44 115 88 118L98 128Z',ink)+fine('M33 98Q3 96 21 115L48 122')
    +group('translate(90 35) rotate(-32)',circle(0,20,12,grey)+path('M-10-5V-16H10V-5Z',ink)+path('M-33 20Q-27-8 0-9Q25-9 33 20Q0 25-33 20Z',paper)+hatch(-22,8,5,10)+fine('M4-4Q18 0 23 15'))
    +path('M101 121Q95 111 106 108H164V127H105Q101 126 101 121Z',paper)+rect(110,93,61,15,3,grey)
    +fine('M108 113H154M105 117H160M115 121H152M119 97H164M113 102H155M111 69L115 83M130 62L148 74M134 52L157 54')
    +star(146,30,.95)+star(166,42,.65)+star(99,88,.6);
  const ticket=path('M-72-29H72V-8A8 8 0 0 0 72 8V29H-72V8A8 8 0 0 0-72-8Z',paper)
    +rect(-61,-22,83,44,1,grey)+rect(-57,-18,75,36,1)+group('translate(47 0) rotate(-90)',type(0,4,'01357',13))
    +repeat(8,i=>circle(32,-24+i*7,.55,ink,1))
    +path('M-50 8H10M-47 2L-42-2V-10H-38V-3H-26V-11H-14V2ZM-9-10H8V2H-9Z',ink,1.2)
    +circle(-39,5,3)+circle(-24,5,3)+circle(-6,5,2.5)+circle(5,5,2.5)
    +rect(-23,-8,5,5,0)+rect(-6,-7,11,4,0)+hatch(-45,11,16,2);
  const tickets=group('translate(91 62) rotate(-22)',ticket)+group('translate(106 87) rotate(8)',ticket)+star(159,24)+star(174,36,.52);
  const calendar=(date)=>path('M-32-36L34-36L43 38H-27Z',ink)
    +rect(-37,-29,73,67,3,grey)+rect(-37,-36,73,67,3)
    +path('M-37-33H36V-15H-37Z',grey)
    +repeat(5,i=>rect(-28+i*13,-42,4,12,2,ink))
    +type(-1,16,date,28)+fine('M-23 22H20M-33 34H33M-28-12L-32-6M-23-12L-32-1');
  const age=group('translate(64 70) rotate(-13) scale(.95)',calendar('1963'))+
    group('translate(131 85) rotate(6)',calendar('20'))+group('translate(113 42) rotate(29) scale(.75)',twig);
  const letter=rect(-68,-39,136,78,1)+rect(28,-32,32,24,0,grey)+path('M30-12L39-20L45-15L50-18L59-12',ink,1)
    +fine('M8-30q8-6 18 0t18 0M7-26q9-6 19 0t18 0M8-22q8-6 18 0t18 0M6-5V26')
    +circle(34,-26,2)+pageLines(-57,-20,8,48)+pageLines(17,6,4,37);
  const glass=path('M117 86L169 123L162 132L111 92Z',ink)+circle(88,68,39,grey,2.3)+circle(88,68,33)
    +fine('M60 62Q62 46 81 41M99 95Q111 91 116 78M65 90L71 94')
    +pageLines(68,56,4,37)+path('M64 78Q87 75 104 78')
    +'<path d="M127 97L162 122M122 94L118 99" stroke="white" stroke-width="1.4"/>';
  const detective=group('translate(96 73) rotate(-10)',letter)+glass;
  const camera=path('M34 73C8 62 4 106 45 126M155 74C207 42 190 143 163 115M162 72C198 50 184 130 167 109','none',3.2)
    +rect(49,38,20,14,2,grey)+rect(136,34,22,13,1)+hatch(139,35,7,7)
    +path('M76 47L84 27H123L132 47Z',grey)+rect(88,31,31,14,1,ink)+rect(96,34,13,7)
    +rect(32,45,139,81,8)+rect(32,65,139,52,4,ink)+rect(39,50,23,10,2,grey)+rect(139,50,20,9,1,ink)
    +repeat(8,i=>group(`translate(0 ${i*6})`,'<path d="M40 69h16M147 69h17" stroke="#99948a" stroke-width=".85"/>'))
    +circle(102,85,40,grey,2)+circle(102,85,35)+repeat(36,i=>group(`rotate(${i*10} 102 85)`,fine('M102 47v3')))
    +circle(102,85,30,ink)+circle(102,85,24,grey)+circle(102,85,20,ink)+circle(94,77,6)+circle(105,71,2.8)
    +star(42,25,1.15)+star(60,15,.62);
  const reel=circle(0,0,30,grey)+circle(0,0,27)+circle(0,0,4,ink)
    +repeat(6,i=>group(`rotate(${60*i})`,circle(0,-16.7,6.8,ink)));
  const cinema=path('M148 87L193 63V123L148 102Z','#f4f1e9',0)
    +fine('M163 76L190 62M164 92L184 91M166 107L192 120')
    +path('M47 126L60 103H65L57 126ZM99 126L89 104H96L110 126Z',ink)
    +rect(38,65,85,49,6,grey)+rect(116,80,27,22,2,ink)+path('M133 80L153 72V111L133 102Z',paper)+rect(149,72,7,39,2,ink)
    +repeat(6,i=>path(`M48 ${79+i*4}h19`))+circle(103,96,10)+circle(103,96,6,ink)+circle(80,99,4)
    +group('translate(49 45)',reel)+group('translate(110 41)',reel)
    +path('M20 52Q19 74 37 89M77 59L74 69M125 67L121 75')+star(174,44)+star(158,32,.6);
  const plates={mic,birds,book,tree,lamp,tickets,age,detective,camera,cinema};
  return key=>`<svg class="guide-art" viewBox="0 0 200 150" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
    <g stroke="${ink}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none">
      ${['birds','tickets','detective'].includes(key)?'':shadow}${plates[key]}
    </g></svg>`;
})();
