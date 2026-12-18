const assert = require('node:assert/strict');
const path = require('node:path');
const isolated = require('./isolated.cjs');

async function check(browser,root,tmp,width) {
 const p=await browser.newPage({viewport:{width,height:750}});
 p.setDefaultTimeout(7000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const audio='/media/'+'c'.repeat(32)+'.wav';
 let offline=true;
 await p.route('**/*',async r=>{
 const url=r.request().url();
 if(!url.startsWith(root+'/'))return r.abort();
 if(url===root+'/api/state'){
 const response=await r.fetch(),json=await response.json();
 Object.assign(json.sources.src1,{audio,dur:'0:12'});
 return r.fulfill({response,json});
 }
 if(url===root+audio)return offline?r.abort():r.fulfill({path:path.join(tmp,'silent.wav'),contentType:'audio/wav'});
 return r.continue();
 });
 await p.addInitScript(()=>{const A=window.Audio; window.Audio=class extends A{constructor(src){super(src);window.testAudio=this}}});
 await p.goto(root+'/#/s/move/chapter/ch1');
 const ref='.reference[data-src=src1]';
 await p.click(ref);
 await p.click('#sheet .voice');
 await p.waitForSelector('#sheet [data-action=retry-voice]');
 assert((await p.innerText('#sheet .src-text')).length>25);
 assert(await p.evaluate(()=>{const s=document.querySelector('#sheetBody');return s.scrollWidth<=s.clientWidth+1}));
 offline=false;
 await p.click('#sheet [data-action=retry-voice]');
 await p.waitForFunction(()=>window.testAudio.currentTime>0);
 await p.click('#sheet [data-action=person]');
 assert(await p.evaluate(()=>window.testAudio.paused));
 await p.keyboard.press('Escape');
 await p.waitForFunction(sel=>document.activeElement.matches(sel),ref);
 await p.click('.reader-menu > summary'); await p.click('[data-action=toggle-edit]');await p.click('[data-action=edit-blk][data-i="0"]');
 await p.fill('#ed','Семейный сад');
 await p.click('.reader-menu > summary'); await p.click('[data-action=chapter-sources]');
 await p.click('#sheet [data-action=source][data-src=src1]');
 await p.keyboard.press('Escape');await p.waitForSelector('#sheet',{state:'hidden'});
 assert.equal(await p.inputValue('#ed'),'Семейный сад');
 assert.deepEqual(errors,[]); console.log(width,'OK');await p.close();
}

isolated(check).catch(e=>{console.error(e);process.exitCode=1;});
