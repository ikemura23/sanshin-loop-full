// =====================================================================
//  プログラム生成の音源（外部ファイル不要）
//  すべてモノラル Float32Array を返す。振幅はおおむね ±1 以内。
// =====================================================================

// ---------------------------------------------------------------------
// 共通ユーティリティ
// ---------------------------------------------------------------------
/** 固定シードの乱数（mulberry32） */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** 1次ローパス（その場で書き換え） */
export function onePoleLowpass(buf: Float32Array, cutoffHz: number, sr: number): Float32Array {
  const a = Math.exp((-2 * Math.PI * cutoffHz) / sr);
  let y = 0;
  for (let i = 0; i < buf.length; i++) {
    y = (1 - a) * buf[i] + a * y;
    buf[i] = y;
  }
  return buf;
}

/** 1次ハイパス（その場で書き換え） */
export function onePoleHighpass(buf: Float32Array, cutoffHz: number, sr: number): Float32Array {
  const a = Math.exp((-2 * Math.PI * cutoffHz) / sr);
  let lp = 0;
  for (let i = 0; i < buf.length; i++) {
    lp = (1 - a) * buf[i] + a * lp;
    buf[i] = buf[i] - lp;
  }
  return buf;
}

/** RBJ バイクアッド（その場で書き換え） */
export function biquad(
  buf: Float32Array,
  type: 'lowpass' | 'highpass' | 'bandpass' | 'peak',
  freq: number,
  q: number,
  sr: number,
  gainDb = 0,
): Float32Array {
  const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (type === 'lowpass') {
    b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (type === 'bandpass') {
    b0 = alpha; b1 = 0; b2 = -alpha;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else {
    const A = Math.pow(10, gainDb / 40);
    b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A;
    a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    buf[i] = y;
  }
  return buf;
}

function softClip(x: number): number {
  return Math.tanh(x);
}

function noiseBuffer(n: number, rng: () => number): Float32Array {
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) b[i] = rng() * 2 - 1;
  return b;
}

function normalizePeak(buf: Float32Array, peak = 0.9): Float32Array {
  let m = 0;
  for (let i = 0; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i]));
  if (m > 0) {
    const g = peak / m;
    for (let i = 0; i < buf.length; i++) buf[i] *= g;
  }
  return buf;
}

// ---------------------------------------------------------------------
// 三線フォールバック: Karplus-Strong 撥弦 ＋ 蛇皮胴っぽい鼻にかかった共鳴
// ---------------------------------------------------------------------
export function synthSanshinPluck(freq: number, sr: number, durSec = 2.2, seed = 1): Float32Array {
  const n = Math.floor(durSec * sr);
  const out = new Float32Array(n);
  const rng = makeRng(seed + Math.round(freq * 100));
  const period = sr / freq;
  const len = Math.max(2, Math.floor(period));
  const frac = period - len; // 小数遅延をオールパスで補正
  const apC = (1 - frac) / (1 + frac);
  const line = new Float32Array(len);
  // 励振: バチで弾いた硬めのノイズ。少しだけ低域を削って明るく
  for (let i = 0; i < len; i++) line[i] = rng() * 2 - 1;
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const v = line[i];
    line[i] = v - 0.3 * prev;
    prev = v;
  }
  let idx = 0;
  let last = 0;
  let apX1 = 0, apY1 = 0;
  // 高音ほど早く減衰
  const decay = 0.9965 - Math.min(0.004, freq / 400000);
  for (let i = 0; i < n; i++) {
    const cur = line[idx];
    const nextIdx = idx + 1 === len ? 0 : idx + 1;
    // 減衰付き平均（ローパス）。0.55/0.45 で少し明るさを残す
    let v = decay * (0.55 * cur + 0.45 * line[nextIdx]);
    // 小数遅延オールパス
    const ap = apC * v + apX1 - apC * apY1;
    apX1 = v; apY1 = ap; v = ap;
    line[idx] = v;
    out[i] = cur;
    idx = nextIdx;
    last = cur;
  }
  void last;
  // 胴鳴り: 中高域の鼻にかかったピーク（蛇皮のビリつき感）
  const body = out.slice();
  biquad(body, 'bandpass', 1400, 2.5, sr);
  const body2 = out.slice();
  biquad(body2, 'bandpass', 2900, 4, sr);
  for (let i = 0; i < n; i++) out[i] = out[i] * 0.75 + body[i] * 1.1 + body2[i] * 0.5;
  // バチのアタック音
  const atkLen = Math.floor(0.006 * sr);
  for (let i = 0; i < atkLen; i++) out[i] += (rng() * 2 - 1) * 0.35 * (1 - i / atkLen);
  biquad(out, 'highpass', 90, 0.7, sr);
  // 末尾フェード
  const fade = Math.floor(0.05 * sr);
  for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
  return normalizePeak(out, 0.9);
}

// ---------------------------------------------------------------------
// 島太鼓
// ---------------------------------------------------------------------
/** 低い「ドン」: ピッチが落ちる胴鳴り＋打撃ノイズ */
export function synthTaikoDon(sr: number, seed = 7): Float32Array {
  const dur = 0.7;
  const n = Math.floor(dur * sr);
  const out = new Float32Array(n);
  const rng = makeRng(seed);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f = 58 + 75 * Math.exp(-t * 28);
    phase += (2 * Math.PI * f) / sr;
    const env = Math.exp(-t * 6.5) * Math.min(1, t / 0.002);
    out[i] = Math.sin(phase) * env + 0.3 * Math.sin(phase * 2.03) * Math.exp(-t * 14);
  }
  const hit = noiseBuffer(Math.floor(0.03 * sr), rng);
  biquad(hit, 'lowpass', 1200, 0.8, sr);
  for (let i = 0; i < hit.length; i++) out[i] += hit[i] * 0.5 * (1 - i / hit.length);
  for (let i = 0; i < n; i++) out[i] = softClip(out[i] * 1.4);
  return normalizePeak(out, 0.95);
}

/** 高い「カッ」: 胴の縁を叩く硬い音 */
export function synthTaikoKa(sr: number, seed = 11): Float32Array {
  const dur = 0.09;
  const n = Math.floor(dur * sr);
  const rng = makeRng(seed);
  const out = noiseBuffer(n, rng);
  biquad(out, 'bandpass', 1900, 1.6, sr);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    phase += (2 * Math.PI * 820) / sr;
    const env = Math.exp(-t * 70);
    out[i] = (out[i] * 1.6 + Math.sin(phase) * 0.6 + Math.sin(phase * 2.7) * 0.25) * env;
  }
  return normalizePeak(out, 0.9);
}

// ---------------------------------------------------------------------
// 三板（サンバ）: 3枚の板を打ち合わせる乾いた音
// ---------------------------------------------------------------------
export function synthSanba(sr: number, variant: 'cha' | 'chi', seed = 23): Float32Array {
  const rng = makeRng(seed + (variant === 'chi' ? 99 : 0));
  const dur = variant === 'cha' ? 0.12 : 0.06;
  const n = Math.floor(dur * sr);
  const out = new Float32Array(n);
  // 板が2〜3回細かく当たる
  const clicks = variant === 'cha' ? [0, 0.007, 0.016] : [0, 0.005];
  const gains = variant === 'cha' ? [1, 0.7, 0.45] : [0.8, 0.5];
  clicks.forEach((t0, k) => {
    const start = Math.floor(t0 * sr);
    const clen = Math.floor(0.03 * sr);
    const c = noiseBuffer(clen, rng);
    biquad(c, 'bandpass', variant === 'cha' ? 3200 + k * 400 : 4200, 2.2, sr);
    for (let i = 0; i < clen && start + i < n; i++) {
      const t = i / sr;
      out[start + i] += c[i] * gains[k] * Math.exp(-t * (variant === 'cha' ? 90 : 140));
    }
  });
  // 木の響き
  let p = 0;
  for (let i = 0; i < n; i++) {
    p += (2 * Math.PI * 1650) / sr;
    out[i] += Math.sin(p) * 0.18 * Math.exp((-i / sr) * 60);
  }
  biquad(out, 'highpass', 900, 0.7, sr);
  return normalizePeak(out, 0.9);
}

// ---------------------------------------------------------------------
// ベース: サイン＋三角の丸いベース（指弾きエレベ寄り）
// ---------------------------------------------------------------------
export function synthBass(freq: number, durSec: number, sr: number, velocity = 0.8): Float32Array {
  const release = 0.08;
  const n = Math.floor((durSec + release) * sr);
  const out = new Float32Array(n);
  let ph = 0;
  const holdEnd = durSec;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    ph += (2 * Math.PI * freq) / sr;
    const tri = (2 / Math.PI) * Math.asin(Math.sin(ph));
    let env = Math.min(1, t / 0.005) * (0.65 + 0.35 * Math.exp(-t * 5));
    if (t > holdEnd) env *= Math.max(0, 1 - (t - holdEnd) / release);
    // 弾いた瞬間の倍音
    const pluck = Math.sin(ph * 2) * 0.25 * Math.exp(-t * 18) + Math.sin(ph * 3) * 0.1 * Math.exp(-t * 25);
    out[i] = softClip((Math.sin(ph) * 0.8 + tri * 0.35 + pluck) * 1.2) * env * velocity;
  }
  onePoleLowpass(out, 900, sr);
  return out;
}

// ---------------------------------------------------------------------
// コード用の柔らかいパッド: デチューンしたノコギリ波＋ローパス＋ゆっくりした立ち上がり
// ---------------------------------------------------------------------
export function synthPad(freqs: number[], durSec: number, sr: number, velocity = 0.6, seed = 5): Float32Array {
  const attack = 0.12;
  const release = 0.6;
  const n = Math.floor((durSec + release) * sr);
  const out = new Float32Array(n);
  const rng = makeRng(seed);
  const detunes = [-0.07, 0, 0.07];
  for (const f of freqs) {
    for (const d of detunes) {
      const ff = f * Math.pow(2, d / 12);
      let ph = rng();
      const inc = ff / sr;
      for (let i = 0; i < n; i++) {
        ph += inc;
        if (ph >= 1) ph -= 1;
        // ポリBLEP 無しの単純なノコギリ。後段のローパスで丸める
        out[i] += (2 * ph - 1) * 0.5 + Math.sin(2 * Math.PI * ph) * 0.5;
      }
    }
  }
  const norm = 0.5 / Math.sqrt(freqs.length * detunes.length);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let env = Math.min(1, t / attack);
    if (t > durSec) env *= Math.max(0, 1 - (t - durSec) / release);
    out[i] *= norm * env * velocity;
  }
  biquad(out, 'lowpass', 1600, 0.6, sr);
  onePoleLowpass(out, 2600, sr);
  return out;
}
