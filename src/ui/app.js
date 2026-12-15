// 試聴UI: パート別WAV（ステム）を Web Audio で同時にループ再生し、ミュート/ソロ/音量を操作する
const $ = (id) => document.getElementById(id);

const state = {
  songs: [],
  parts: [],
  current: null, // /api/render の結果
  ctx: null,
  master: null,
  buffers: {}, // part -> AudioBuffer
  sources: [],
  gains: {}, // part -> GainNode
  analysers: {},
  track: {}, // part -> { gain, mute, solo }
  playing: false,
  startedAt: 0, // ctx 時刻でループ位置0に相当する時刻
  duration: 0,
  renderSeq: 0,
};

// ------------------------------------------------------------------
// API
// ------------------------------------------------------------------
async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

function busy(on, text = 'レンダリング中…') {
  $('busy').hidden = !on;
  $('busyText').textContent = text;
}

// ------------------------------------------------------------------
// オーディオ
// ------------------------------------------------------------------
function ensureCtx() {
  if (state.ctx) return state.ctx;
  const ctx = new AudioContext();
  const comp = ctx.createDynamicsCompressor(); // 音量を上げすぎたときの保険
  comp.threshold.value = -3;
  comp.ratio.value = 8;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  const master = ctx.createGain();
  master.connect(comp).connect(ctx.destination);
  state.ctx = ctx;
  state.master = master;
  for (const p of state.parts) {
    const g = ctx.createGain();
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    g.connect(an);
    g.connect(master);
    state.gains[p.id] = g;
    state.analysers[p.id] = an;
  }
  applyGains(true);
  return ctx;
}

function position() {
  if (!state.playing || !state.duration) return 0;
  const t = state.ctx.currentTime - state.startedAt;
  return ((t % state.duration) + state.duration) % state.duration;
}

function stopSources() {
  for (const s of state.sources) {
    try { s.stop(); } catch {}
    s.disconnect();
  }
  state.sources = [];
}

function startAt(offset) {
  const ctx = ensureCtx();
  stopSources();
  const when = ctx.currentTime + 0.06;
  for (const [part, buf] of Object.entries(state.buffers)) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true; // WAV自体がシームレスなので全体をそのままループ
    src.connect(state.gains[part]);
    src.start(when, offset % buf.duration);
    state.sources.push(src);
  }
  state.startedAt = when - offset;
  state.playing = true;
  $('playBtn').textContent = '❚❚';
  $('playBtn').setAttribute('aria-label', '停止');
}

function stop() {
  stopSources();
  state.playing = false;
  $('playBtn').textContent = '▶';
  $('playBtn').setAttribute('aria-label', '再生');
}

function applyGains(immediate = false) {
  if (!state.ctx) return;
  const anySolo = Object.values(state.track).some((t) => t.solo);
  for (const p of state.parts) {
    const t = state.track[p.id];
    const v = t.mute || (anySolo && !t.solo) ? 0 : t.gain;
    const g = state.gains[p.id].gain;
    if (immediate) g.value = v;
    else g.setTargetAtTime(v, state.ctx.currentTime, 0.02);
  }
}

async function loadBuffers(stems) {
  const ctx = ensureCtx();
  const entries = await Promise.all(
    Object.entries(stems).map(async ([part, url]) => {
      const ab = await (await fetch(url)).arrayBuffer();
      return [part, await ctx.decodeAudioData(ab)];
    }),
  );
  return Object.fromEntries(entries);
}

// ------------------------------------------------------------------
// レンダリング
// ------------------------------------------------------------------
async function render(id, bpm) {
  const seq = ++state.renderSeq;
  busy(true, `レンダリング中… (BPM ${bpm ?? '既定'})`);
  try {
    const wasPlaying = state.playing;
    const frac = state.duration ? position() / state.duration : 0;
    const r = await api('/api/render', { id, bpm });
    if (seq !== state.renderSeq) return; // より新しい依頼が来ている
    busy(true, '読み込み中…');
    const buffers = await loadBuffers(r.stems);
    if (seq !== state.renderSeq) return;
    state.current = r;
    state.buffers = buffers;
    state.duration = r.durationSec;
    setBpmUi(r.bpm);
    renderStrips();
    renderFiles();
    renderSampleStatus(r.samples);
    drawTicks(r.bars);
    $('durLabel').textContent = `${r.durationSec.toFixed(1)}秒 / ${r.bars}小節 · ${r.renderMs}ms`;
    $('playBtn').disabled = false;
    $('seamBtn').disabled = false;
    $('exportBtn').disabled = false;
    // 再生中なら同じ相対位置から続ける
    if (wasPlaying) startAt(frac * state.duration);
  } catch (e) {
    alert(`レンダリングに失敗しました:\n${e.message}`);
  } finally {
    if (seq === state.renderSeq) busy(false);
  }
}

// ------------------------------------------------------------------
// UI
// ------------------------------------------------------------------
function renderSongMeta() {
  const s = state.songs.find((x) => x.id === $('songSelect').value);
  if (!s) return;
  $('songMeta').innerHTML = [s.style, s.chindami, s.scale, `${s.bars}小節`, `BPM ${s.bpm}`]
    .map((t) => `<span>${escapeHtml(String(t))}</span>`)
    .join('');
  $('songDesc').textContent = s.description;
}

function renderSampleStatus(st) {
  const el = $('sampleStatus');
  el.className = 'pill';
  if (st.mode === 'samples') {
    el.textContent = `三線音源: サンプル ${st.total}/${st.total}`;
    el.classList.add('ok');
  } else if (st.mode === 'partial') {
    el.textContent = `三線音源: サンプル ${st.loaded.length}/${st.total}（不足はピッチシフト）`;
    el.classList.add('partial');
  } else {
    el.textContent = '三線音源: 合成プラック（samples/sanshin/ 未配置）';
  }
}

function renderStrips() {
  const box = $('strips');
  box.innerHTML = '';
  for (const p of state.parts) {
    const t = state.track[p.id];
    const has = !!state.buffers[p.id];
    const el = document.createElement('div');
    el.className = 'strip' + (has ? '' : ' empty');
    el.innerHTML = `
      <div class="name">${p.label}</div>
      <div class="btns">
        <button class="mute ${t.mute ? 'on' : ''}" title="ミュート">M</button>
        <button class="solo ${t.solo ? 'on' : ''}" title="ソロ">S</button>
      </div>
      <input type="range" min="0" max="150" value="${Math.round(t.gain * 100)}" aria-label="${p.label}の音量" />
      <div class="vol">${has ? `${Math.round(t.gain * 100)}%` : 'なし'}</div>
      <div class="meter"><i></i></div>`;
    const [mute, solo] = el.querySelectorAll('button');
    const range = el.querySelector('input');
    const vol = el.querySelector('.vol');
    mute.onclick = () => { t.mute = !t.mute; mute.classList.toggle('on', t.mute); applyGains(); };
    solo.onclick = () => { t.solo = !t.solo; solo.classList.toggle('on', t.solo); applyGains(); };
    range.oninput = () => { t.gain = range.value / 100; vol.textContent = has ? `${range.value}%` : 'なし'; applyGains(); };
    el.dataset.part = p.id;
    box.appendChild(el);
  }
}

function renderFiles() {
  const r = state.current;
  const links = [`<a href="${r.master}" download>🎵 ${r.id}.wav（全体）</a>`];
  for (const p of state.parts) {
    if (r.stems[p.id]) links.push(`<a href="${r.stems[p.id]}" download>${p.label}</a>`);
  }
  $('fileLinks').innerHTML = links.join('');
  $('warnings').innerHTML = r.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('');
}

function drawTicks(bars) {
  $('barTicks').innerHTML = Array.from({ length: bars }, (_, i) => `<i class="${(i + 1) % 8 === 0 && i + 1 < bars ? 'section' : ''}"></i>`).join('');
}

function setBpmUi(bpm) {
  $('bpmSlider').value = bpm;
  $('bpmValue').textContent = bpm;
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const meterData = new Float32Array(512);
function tick() {
  if (state.current) {
    const pos = position();
    const frac = state.duration ? pos / state.duration : 0;
    $('progressFill').style.width = `${frac * 100}%`;
    const bar = Math.floor(frac * state.current.bars) + 1;
    $('posLabel').textContent = state.playing ? `${bar}小節目 / ${state.current.bars}  (${pos.toFixed(1)}秒)` : '停止中';
    for (const el of document.querySelectorAll('.strip')) {
      const an = state.analysers[el.dataset.part];
      let level = 0;
      if (an && state.playing) {
        an.getFloatTimeDomainData(meterData);
        let s = 0;
        for (const v of meterData) s += v * v;
        level = Math.min(1, Math.sqrt(s / meterData.length) * 4);
      }
      el.querySelector('.meter i').style.width = `${level * 100}%`;
    }
  }
  requestAnimationFrame(tick);
}

// ------------------------------------------------------------------
// イベント
// ------------------------------------------------------------------
let bpmTimer = 0;
function requestBpm(bpm, delay = 350) {
  bpm = Math.max(50, Math.min(200, Math.round(bpm)));
  setBpmUi(bpm);
  clearTimeout(bpmTimer);
  bpmTimer = setTimeout(() => render(state.current.id, bpm), delay);
}

function bindEvents() {
  $('songSelect').onchange = async () => {
    stop();
    renderSongMeta();
    await render($('songSelect').value);
  };
  $('playBtn').onclick = () => {
    ensureCtx().resume();
    state.playing ? stop() : startAt(0);
  };
  $('seamBtn').onclick = () => {
    ensureCtx().resume();
    startAt(Math.max(0, state.duration - 3));
  };
  $('progress').onclick = (e) => {
    if (!state.duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    ensureCtx().resume();
    startAt(((e.clientX - rect.left) / rect.width) * state.duration);
  };
  $('bpmSlider').oninput = () => { $('bpmValue').textContent = $('bpmSlider').value; };
  $('bpmSlider').onchange = () => requestBpm(Number($('bpmSlider').value), 0);
  for (const b of document.querySelectorAll('.step')) {
    b.onclick = () => requestBpm(Number($('bpmSlider').value) + Number(b.dataset.bpm));
  }
  $('bpmReset').onclick = () => state.current && requestBpm(state.current.defaultBpm, 0);
  $('exportBtn').onclick = async () => {
    busy(true, '書き出し中…');
    try {
      const r = await api('/api/export', { id: state.current.id, tracks: state.track });
      const a = document.createElement('a');
      a.href = r.url;
      a.download = r.path.split('/').pop();
      a.textContent = `💾 ${r.path}`;
      $('fileLinks').appendChild(a);
    } catch (e) {
      alert(e.message);
    } finally {
      busy(false);
    }
  };
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT' && !$('playBtn').disabled) {
      e.preventDefault();
      $('playBtn').click();
    }
  });
}

async function init() {
  const data = await api('/api/songs');
  state.songs = data.songs;
  state.parts = data.parts;
  for (const p of state.parts) state.track[p.id] = { gain: 1, mute: false, solo: false };
  renderSampleStatus(data.samples);
  $('songSelect').innerHTML = state.songs.map((s) => `<option value="${s.id}">${escapeHtml(s.title)} — ${s.id}</option>`).join('');
  if (data.errors.length) {
    $('warnings').innerHTML = data.errors.map((e) => `<li>読み込みエラー ${escapeHtml(e.id)}: ${escapeHtml(e.message)}</li>`).join('');
  }
  bindEvents();
  renderStrips();
  requestAnimationFrame(tick);
  if (state.songs.length) {
    renderSongMeta();
    await render(state.songs[0].id);
  }
}

init().catch((e) => alert(e.message));
