// Start the listening room first. Needs Playwright + Chromium for this test only.
// PLAYWRIGHT_PATH and CHROME_PATH can point at an existing local installation.
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined,headless:true});
  try {
    const page=await browser.newPage(); const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(process.env.LISTEN_URL || 'http://127.0.0.1:8767/');
    const btn=id=>page.locator(`[data-id="${id}"]`);
    const time=()=>page.locator('#seek').evaluate(e=>Number(e.value));
    await page.click('#play'); await page.waitForFunction(()=>Number(document.querySelector('#seek').value)>0.6);
    const begin=await time();
    for(const id of ['lead','air','bass']){await btn(id).click(); assert.equal(await btn(id).getAttribute('aria-pressed'),'true');}
    await page.click('#bypass'); assert.equal(await page.textContent('#taste'),'原声直通');
    await page.click('#bypass'); assert.equal(await page.textContent('#taste'),'低频厚实');
    assert.ok(await time()>=begin,'switch without restarting the transport');
    await btn('air').click(); await page.selectOption('#song','vibe-ace');
    await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停') && Number(document.querySelector('#seek').value)>.25);
    assert.match(await page.textContent('#who'),/言言/); await page.click('#play');
    await page.reload(); await page.waitForFunction(()=>!document.querySelector('#play').disabled);
    assert.equal(await btn('air').getAttribute('aria-pressed'),'true');
    await page.locator('#file').setInputFiles(require('node:path').resolve(__dirname,'../listening-room/tracks/vibe-ace.mp3'));
    await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('本机文件'));
    await page.locator('#file').setInputFiles({name:'bad.wav',mimeType:'audio/wav',buffer:Buffer.from('not audio')});
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('无法解码'));
    await page.selectOption('#song','sugar-plum'); await page.waitForFunction(()=>!document.querySelector('#play').disabled);
    await page.setViewportSize({width:375,height:800}); assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const reports=await page.evaluate(async()=>{
      const {prepare,listeners,response}=await import('./audio.js'); const ctx=new OfflineAudioContext(2,1,48000);
      const curves=listeners.map(p=>response(p));
      if (!(curves[0][0]>3 && Math.max(...curves[1])>2.8 && curves[2][120]>3)) throw Error('unexpected EQ response');
      const out=[];
      for(const song of ['edm','vibe-ace','sugar-plum']){
        const x=await ctx.decodeAudioData(await (await fetch(`tracks/${song}.mp3`)).arrayBuffer());
        const vs=Object.values(await prepare(x));
        const levels=vs.map(v=>10*Math.log10(v.power*v.trim**2));
        out.push({song,seconds:x.duration,peakDb:Math.max(...vs.map(v=>20*Math.log10(v.peak*v.trim))),levelSpread:Math.max(...levels)-Math.min(...levels),aligned:vs.every(v=>v.buffer.length===x.length)});
      }
      return out;
    });
    for(const r of reports){assert.ok(r.aligned && r.levelSpread<.001 && r.peakDb<=-1.99 && Math.abs(r.seconds-20)<.05);}
    assert.deepEqual(errors,[]); console.table(reports); console.log('PASS: playback, listener switches, bypass, track change, persistence, local file, decode error, mobile width and DSP checks.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
