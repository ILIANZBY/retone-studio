import {listeners, flat, response, prepare, Deck} from './audio.js';
const $ = id => document.getElementById(id);
const note = text => { $('status').textContent = text; };
const storageKey = 'retone.listening-room.listener.v1';
let saved; try { saved=localStorage.getItem(storageKey); } catch { /* optional */ }
let listener = listeners.find(p=>p.id===saved) ?? listeners[0], bypass=false;
let deck, revision=0, localFile, wantsPlay=false, ready=false, request;
const fmt = t=>`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
const db = v=>(v>0?'+':'')+Number(v.toFixed(1))+' dB';
for (const [i,p] of listeners.entries()) {
  const btn=document.createElement('button'); btn.className='person'; btn.dataset.id=p.id;
  btn.innerHTML=`<span class="symbol" aria-hidden="true">${['●','◆','✳'][i]}</span><strong>${p.name}</strong><span>${p.taste}</span>`;
  btn.onclick=()=>{listener=p; bypass=false; try { localStorage.setItem(storageKey,p.id); } catch {} updateProfile();};
  $('people').append(btn);
}
function updateProfile() {
  const mode=bypass?flat:listener;
  for (const btn of $('people').children) btn.setAttribute('aria-pressed',btn.dataset.id===listener.id);
  $('bypass').setAttribute('aria-pressed',bypass);
  $('who').textContent=`当前听众 / ${listener.name}${bypass?'　·　对比中':''}`;
  $('taste').textContent=mode.taste; $('cue').textContent=mode.cue;
  const freq=response(mode);
  $('curve').setAttribute('d',Array.from(freq,(v,i)=>`${i?'L':'M'}${12+456*i/(freq.length-1)} ${(63-v*10.5).toFixed(2)}`).join(' '));
  $('values').replaceChildren(...mode.gains.map((v,i)=>{const tag=document.createElement('span'); tag.textContent=`${['低频','存在感','高频'][i]} ${db(v)}`; return tag;}));
  deck?.select(mode.id);
}
$('bypass').onclick=()=>{bypass=!bypass; updateProfile();};
function transport() {
  $('play').disabled=$('seek').disabled=!ready;
  $('play').textContent=deck?.playing?'Ⅱ 暂停':'▶ 播放';
  $('seek').max=deck?.duration || 20;
}
async function loadSong() {
  const rev=++revision, id=$('song').value, current=()=>rev===revision;
  request?.abort(); request=new AbortController();
  ready=false; deck?.load(null); transport(); note('正在本机准备片段，匹配四个版本的试听响度…');
  const isLocal=id==='local';
  try {
    if (!deck) deck=new Deck(new AudioContext());
    let bytes;
    if (isLocal) bytes=await localFile.arrayBuffer();
    else { const r=await fetch(`tracks/${id}.mp3`,{signal:request.signal}); if (!r.ok) throw Error('无法读取内置片段。'); bytes=await r.arrayBuffer(); }
    if (!current()) return;
    let input=await deck.ctx.decodeAudioData(bytes); if (!current()) return;
    if (input.duration<0.5 || input.numberOfChannels>2) throw Error('请使用至少半秒的单声道或立体声录音。');
    // Built-in excerpts are 20 s; for uploads skip 12 s of intro when possible.
    const rate=input.sampleRate, n=Math.min(input.length,20*rate), start=isLocal?Math.min(12*rate,input.length-n):0;
    if (n!==input.length) {
      const clip=deck.ctx.createBuffer(input.numberOfChannels,n,rate);
      for (let ch=0;ch<input.numberOfChannels;ch++) clip.copyToChannel(input.getChannelData(ch).subarray(start,start+n),ch);
      input=clip;
    }
    const versions=await prepare(input,current); if (!current()) return;
    deck.load(versions); deck.select(bypass?'dry':listener.id); ready=true;
    if (wantsPlay && deck.ctx.state==='running') deck.play();
    note(`${isLocal?'本机文件 '+fmt(start/rate)+' 起':'内置样曲'} · ${fmt(n/rate)} 循环 · 已做响度补偿。切换听众不会重播。`);
  } catch (e) {
    if (!current()) return;
    wantsPlay=false; note(`试听未就绪：${e.name==='EncodingError'?'无法解码，请换用 MP3 或 WAV。':e.message}`);
  } finally { if (current()) transport(); }
}
$('play').onclick=async()=>{
  if (!ready) return;
  if (deck.playing) {wantsPlay=false;deck.pause();transport();return;}
  wantsPlay=true;
  try { await deck.ctx.resume(); if (ready && wantsPlay) deck.play(); }
  catch { wantsPlay=false; note('浏览器未允许播放，请再点一次播放。'); }
  transport();
};
$('seek').oninput=()=>{if (ready) deck.seek(Number($('seek').value));};
$('song').onchange=loadSong; $('browse').onclick=()=>$('file').click();
$('file').onchange=()=>{
  const f=$('file').files[0]; $('file').value=''; if (!f) return;
  if (f.size>32*1024*1024) {note('文件超过 32 MB；请选择较短的录音。');return;}
  localFile=f; let opt=$('song').querySelector('[value="local"]');
  if (!opt) {$('song').add(opt=new Option('','local'));} opt.textContent=f.name; $('song').value='local'; loadSong();
};
function tick() {const t=deck?.position || 0; $('seek').value=t; $('time').textContent=`${fmt(t)} / ${fmt(deck?.duration || 0)}`; requestAnimationFrame(tick);}
updateProfile(); loadSong(); tick();
