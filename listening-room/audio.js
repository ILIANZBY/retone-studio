// One source clip, four aligned renders. No classifier, stems or generative model.
export const bands = [
  {type: 'lowshelf', frequency: 160}, {type: 'peaking', frequency: 2100, Q: 0.85},
  {type: 'highshelf', frequency: 5200},
];
export const listeners = [
  {id: 'bass', name: '阿澈', taste: '低频厚实', gains: [3.5, -0.7, -1.2], cue: '听底鼓和贝斯：鼓点更沉，镲片稍微收敛。'},
  {id: 'lead', name: '小岚', taste: '主唱靠前', gains: [-1.5, 3, -0.5], cue: '听歌词的咬字；纯器乐里，留意主奏音符的轮廓。'},
  {id: 'air', name: '言言', taste: '高频通透', gains: [-1.2, -0.6, 3.4], cue: '听踩镲、拨弦和尾音：高频细节更亮，低音稍轻。'},
];
export const flat = {id: 'dry', gains: [0, 0, 0], taste: '原声直通', cue: '没有施加 EQ。再点一次「对比原声」，回到当前用户的听感。'};
const all = [flat, ...listeners];
const dbToGain = db => 10 ** (db / 20);

function makeFilter(ctx, params) {
  const node = ctx.createBiquadFilter(); node.type = params.type;
  node.frequency.value = params.frequency; node.gain.value = params.gain ?? 0;
  if (params.Q !== undefined) node.Q.value = params.Q;
  return node;
}
function chain(ctx, source, filters) {
  let tail = source;
  for (const params of filters) { const next = makeFilter(ctx, params); tail.connect(next); tail = next; }
  return tail;
}
const settings = profile => bands.map((b,i) => ({...b, gain: profile.gains[i]}));
export function response(profile) {
  const ctx = new OfflineAudioContext(1, 1, 48000);
  const hz = Float32Array.from({length: 121}, (_,i) => 30 * (16000/30) ** (i/120));
  const db = new Float32Array(hz.length), mag = new Float32Array(hz.length), phase = new Float32Array(hz.length);
  for (const params of settings(profile)) {
    makeFilter(ctx, params).getFrequencyResponse(hz, mag, phase);
    mag.forEach((v,i) => db[i] += 20 * Math.log10(v));
  }
  return db;
}
async function render(input, filters) {
  const offline = new OfflineAudioContext(input.numberOfChannels, input.length, input.sampleRate);
  const source = offline.createBufferSource(); source.buffer = input;
  chain(offline, source, filters).connect(offline.destination); source.start();
  return offline.startRendering();
}
async function measure(input) {
  // K-weighted mean-square over the same short excerpt (no gated LUFS claim).
  const weighted = await render(input, [{type:'highshelf', frequency:1500, gain:4}, {type:'highpass', frequency:38, Q:-6}]); // Web Audio highpass Q is in dB
  let energy = 0, peak = 0;
  for (let c=0;c<input.numberOfChannels;c++) {
    const raw = input.getChannelData(c), w = weighted.getChannelData(c);
    for (let i=0;i<raw.length;i++) { peak = Math.max(peak, Math.abs(raw[i])); energy += w[i]*w[i]; }
  }
  return {power: energy / (input.length * input.numberOfChannels), peak};
}
export async function prepare(input, current = () => true) {
  const result = {};
  for (const profile of all) {
    if (!current()) return null;
    const buffer = profile === flat ? input : await render(input, settings(profile));
    result[profile.id] = {buffer, ...await measure(buffer)};
  }
  // Match all versions to dry, then use ONE common attenuation for peak headroom.
  let maxPeak = 0;
  for (const v of Object.values(result)) {
    v.trim = v.power > 1e-12 ? Math.sqrt(result.dry.power / v.power) : 1;
    maxPeak = Math.max(maxPeak, v.trim*v.peak);
  }
  const headroom = Math.min(1, dbToGain(-2)/Math.max(1e-9,maxPeak));
  for (const v of Object.values(result)) v.trim *= headroom;
  return result;
}

export class Deck {
  constructor(ctx) { this.ctx=ctx; this.nodes=[]; this.offset=0; this.mode='dry'; }
  get playing() { return this.nodes.length > 0; }
  get duration() { return this.versions?.dry.buffer.duration || 0; }
  get position() { return this.playing ? (this.offset + Math.max(0, this.ctx.currentTime-this.startTime)) % this.duration : this.offset; }
  load(versions) { this.pause(); this.offset=0; this.versions=versions; }
  play() {
    if (this.playing || !this.versions) return;
    this.startTime = this.ctx.currentTime + .025;
    for (const [id, v] of Object.entries(this.versions)) {
      const src=this.ctx.createBufferSource(), bus=this.ctx.createGain();
      src.buffer=v.buffer; src.loop=true; bus.gain.value=id===this.mode?v.trim:0;
      src.connect(bus).connect(this.ctx.destination); src.start(this.startTime,this.offset);
      this.nodes.push({src,bus,id,trim:v.trim});
    }
  }
  pause() {
    this.offset=this.position;
    for (const {src,bus} of this.nodes) {src.stop(); src.disconnect(); bus.disconnect();}
    this.nodes=[];
  }
  seek(t) {
    const resume=this.playing; this.pause(); this.offset=Math.max(0,Math.min(t,this.duration-.001));
    if (resume) this.play();
  }
  select(mode) {
    this.mode=mode;
    // A shared timebase and complementary smooth gains: no restart or volume jump.
    for (const {id,bus,trim} of this.nodes) bus.gain.setTargetAtTime(id===mode?trim:0, this.ctx.currentTime, .012);
  }
}
