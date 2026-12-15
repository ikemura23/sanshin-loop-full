// =====================================================================
//  レンダラー: Song → パート別ステレオ音声 → シームレスループWAV
//
//  シームレスループの仕組み:
//    曲を2周ぶん並べてレンダリングし、2周目の頭から1周分を切り出す。
//    1周目の終わりで鳴り始めた音の余韻やリバーブは2周目の頭に流れ込んでいるため、
//    切り出した1周をループ再生すると末尾→先頭が途切れずにつながる。
// =====================================================================
import fs from 'node:fs';
import path from 'node:path';
import wavefile from 'wavefile';
import { voiceChord } from './chords.ts';
import { getSanshinSource, loadSampleBank, type SampleBank, type SampleBankStatus } from './sampler.ts';
import { hasSample, inScale, midiToFreq, midiToName, parseNoteName, resolvePitch, resolveSampleForMidi, scaleLabel } from './sanshinMap.ts';
import {
  biquad,
  hashString,
  makeRng,
  onePoleLowpass,
  synthBass,
  synthPad,
  synthSanba,
  synthTaikoDon,
  synthTaikoKa,
} from './synth.ts';
import { PART_NAMES, type PartName, type RenderOverrides, type Song, type TrackMix } from './types.ts';

const { WaveFile } = wavefile as unknown as { WaveFile: typeof import('wavefile').WaveFile };

export const SAMPLE_RATE = 44100;

/** パートごとの既定ミックス */
const DEFAULT_MIX: Record<PartName, Required<Omit<TrackMix, 'mute'>>> = {
  sanshin: { gain: 1.0, pan: 0.0, reverb: 0.22 },
  taiko: { gain: 0.85, pan: -0.15, reverb: 0.12 },
  sanba: { gain: 0.55, pan: 0.3, reverb: 0.15 },
  bass: { gain: 0.75, pan: 0.0, reverb: 0.0 },
  chords: { gain: 0.45, pan: 0.0, reverb: 0.35 },
};

/**
 * 音源ごとの音量の較正値（mix.gain = 1.0 のとき各パートが自然なバランスになるように合わせたもの）。
 * 曲ごとの調整は Song.mix で行い、ここは触らない。
 */
const PART_CALIBRATION: Record<PartName, number> = {
  sanshin: 1.0,
  taiko: 0.3,
  sanba: 2.0,
  bass: 0.3,
  chords: 1.0,
};

export interface Stereo {
  L: Float32Array;
  R: Float32Array;
}

export interface RenderResult {
  song: Song;
  bpm: number;
  sampleRate: number;
  loopSamples: number;
  durationSec: number;
  /** 音が入っているパートだけ */
  stems: Partial<Record<PartName, Stereo>>;
  master: Stereo;
  warnings: string[];
  sampleStatus: SampleBankStatus;
  renderMs: number;
}

// ---------------------------------------------------------------------
// 時間計算
// ---------------------------------------------------------------------
interface Timing {
  stepSec: number;
  loopSec: number;
  loopSamples: number;
  swing: number;
}

function makeTiming(song: Song, bpm: number, sr: number): Timing {
  const stepSec = 60 / bpm / 4;
  const loopSamples = Math.round(song.bars * 16 * stepSec * sr);
  return { stepSec, loopSec: loopSamples / sr, loopSamples, swing: Math.max(0, Math.min(1, song.swing ?? 0)) };
}

/**
 * ステップ → 秒（ループ内）。スウィング時は拍内の位置を区分線形に変形する:
 * 拍頭 0 → 0、8分裏 2 → 2 + swing*2/3（swing=1 で3連の3つ目）、次の拍頭 4 → 4
 */
function stepToSec(step: number, t: Timing): number {
  const beat = Math.floor(step / 4);
  const pos = step - beat * 4;
  const mid = 2 + (t.swing * 2) / 3;
  const warped = pos <= 2 ? (pos / 2) * mid : mid + ((pos - 2) / 2) * (4 - mid);
  return (beat * 4 + warped) * t.stepSec;
}

// ---------------------------------------------------------------------
// 再生ヘルパー
// ---------------------------------------------------------------------
/** 4点エルミート補間で src を ratio 倍速で dst[start..] に加算する */
function playResampled(
  dst: Float32Array,
  start: number,
  src: Float32Array,
  opts: {
    ratio: number;
    gain: number;
    maxSamples: number; // ここまで鳴らしたらリリース
    releaseSamples: number;
    attackSamples?: number;
    ratioAt?: (i: number) => number; // サンプル位置ごとのピッチ倍率（グライド用）
  },
): void {
  const { ratio, gain, maxSamples, releaseSamples } = opts;
  const attack = opts.attackSamples ?? 0;
  const total = maxSamples + releaseSamples;
  let pos = 0;
  for (let i = 0; i < total; i++) {
    const di = start + i;
    if (di >= dst.length) break;
    const ip = Math.floor(pos);
    if (ip + 2 >= src.length) break;
    const f = pos - ip;
    const xm1 = ip > 0 ? src[ip - 1] : src[ip];
    const x0 = src[ip];
    const x1 = src[ip + 1];
    const x2 = src[ip + 2];
    const c1 = 0.5 * (x1 - xm1);
    const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
    const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
    let v = ((c3 * f + c2) * f + c1) * f + x0;
    let env = gain;
    if (i < attack) env *= i / attack;
    if (i >= maxSamples) env *= 1 - (i - maxSamples) / releaseSamples;
    if (di >= 0) dst[di] += v * env;
    pos += ratio * (opts.ratioAt ? opts.ratioAt(i) : 1);
  }
}

function addBuffer(dst: Float32Array, start: number, src: Float32Array, gain: number): void {
  for (let i = 0; i < src.length; i++) {
    const di = start + i;
    if (di >= dst.length) break;
    if (di >= 0) dst[di] += src[i] * gain;
  }
}

// ---------------------------------------------------------------------
// リバーブ（Freeverb 風: 並列コム8本＋直列オールパス4本、左右で遅延をずらす）
// ---------------------------------------------------------------------
const COMB = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASS = [556, 441, 341, 225];

function reverbChannel(input: Float32Array, sr: number, size: number, spread: number): Float32Array {
  const scale = sr / 44100;
  const fb = 0.7 + 0.28 * size;
  const damp = 0.25;
  const out = new Float32Array(input.length);
  for (const d of COMB) {
    const len = Math.max(1, Math.round((d + spread) * scale));
    const buf = new Float32Array(len);
    let idx = 0;
    let store = 0;
    for (let i = 0; i < input.length; i++) {
      const y = buf[idx];
      store = y * (1 - damp) + store * damp;
      buf[idx] = input[i] * 0.015 + store * fb;
      out[i] += y;
      if (++idx === len) idx = 0;
    }
  }
  for (const d of ALLPASS) {
    const len = Math.max(1, Math.round((d + spread) * scale));
    const buf = new Float32Array(len);
    let idx = 0;
    for (let i = 0; i < out.length; i++) {
      const b = buf[idx];
      const x = out[i];
      buf[idx] = x + b * 0.5;
      out[i] = b - x;
      if (++idx === len) idx = 0;
    }
  }
  return out;
}

function applyReverb(mono: Float32Array, sr: number, size: number): Stereo {
  const send = mono.slice();
  biquad(send, 'highpass', 220, 0.7, sr);
  return { L: reverbChannel(send, sr, size, 0), R: reverbChannel(send, sr, size, 23) };
}

// ---------------------------------------------------------------------
// パートごとの描画（モノラル、長さ = 2周 + 余韻）
// ---------------------------------------------------------------------
interface PartContext {
  song: Song;
  timing: Timing;
  sr: number;
  bank: SampleBank;
  humanize: number;
  warnings: string[];
  bufLen: number;
}

/** 揺れ込みのイベント時刻（ループ内サンプル位置）とベロシティを1周分決める */
function humanizeEvents<T extends { step: number; velocity?: number }>(
  events: T[],
  ctx: PartContext,
  part: PartName,
  defaultVel: number,
): { ev: T; offset: number; vel: number }[] {
  const rng = makeRng(hashString(`${ctx.song.id}:${part}`));
  const maxJitter = 0.008 * ctx.humanize;
  return events.map((ev) => {
    const jitter = (rng() * 2 - 1) * maxJitter;
    const vel = Math.max(0.02, Math.min(1, (ev.velocity ?? defaultVel) * (1 + (rng() * 2 - 1) * 0.12 * ctx.humanize)));
    const sec = stepToSec(ev.step, ctx.timing) + (ev.step === 0 ? Math.abs(jitter) : jitter);
    return { ev, offset: Math.round(sec * ctx.sr), vel };
  });
}

function renderSanshin(ctx: PartContext): Float32Array {
  const { song, sr, bank, timing } = ctx;
  const out = new Float32Array(ctx.bufLen);
  const notes = song.tracks.sanshin ?? [];
  const items = humanizeEvents(notes, ctx, 'sanshin', 0.8);
  const warnedRange = new Set<string>();
  const warnedScale = new Set<string>();
  for (const { ev, offset, vel } of items) {
    const midi = resolvePitch(ev.pitch, song.chindami, song.tuningShift ?? 0);
    const name = midiToName(midi);
    if (!hasSample(midi) && !warnedRange.has(name)) {
      warnedRange.add(name);
      const r = resolveSampleForMidi(midi)!;
      ctx.warnings.push(`三線: ${ev.pitch}(${name}) は保有サンプルに無い音です（${r.sample.name} から ${r.shift > 0 ? '+' : ''}${r.shift} 半音ピッチシフトで補完）`);
    }
    if (!inScale(midi, song.scale, song.key ?? 'C') && !warnedScale.has(name)) {
      warnedScale.add(name);
      ctx.warnings.push(`三線: ${ev.pitch}(${name}) は音階 ${scaleLabel(song.scale, song.key ?? 'C')} の外の音です（意図的なら問題なし）`);
    }
    const src = getSanshinSource(bank, midi);
    const art = ev.articulation ?? 'normal';
    const noteSamples = Math.max(1, Math.round(ev.length * timing.stepSec * sr));
    const release = Math.round(0.07 * sr);
    let gain = vel;
    let attack = 0;
    let lp = 0;
    let ratioAt: ((i: number) => number) | undefined;
    if (art === 'uchi') {
      // 打音: 音量を下げ、アタックを丸め、少しこもらせる
      gain *= 0.55;
      attack = Math.round(0.012 * sr);
      lp = 2200;
    } else if (art === 'kake') {
      // 掛音: 指で引っ掛けるので軽く短い。半音上からごく短く落ちる
      gain *= 0.62;
      attack = Math.round(0.004 * sr);
      lp = 3200;
      const glide = Math.round(0.025 * sr);
      ratioAt = (i) => (i < glide ? Math.pow(2, (1 - i / glide) / 12) : 1);
    }
    for (let pass = 0; pass < 2; pass++) {
      const start = pass * timing.loopSamples + offset;
      if (lp > 0) {
        const tmp = new Float32Array(noteSamples + release);
        playResampled(tmp, 0, src.data, { ratio: src.ratio, gain, maxSamples: noteSamples, releaseSamples: release, attackSamples: attack, ratioAt });
        onePoleLowpass(tmp, lp, sr);
        addBuffer(out, start, tmp, 1);
      } else {
        playResampled(out, start, src.data, { ratio: src.ratio, gain, maxSamples: noteSamples, releaseSamples: release, attackSamples: attack, ratioAt });
      }
    }
  }
  return out;
}

function renderDrums(ctx: PartContext, part: 'taiko' | 'sanba'): Float32Array {
  const { song, sr, timing } = ctx;
  const out = new Float32Array(ctx.bufLen);
  const hits: { step: number; sound: string; velocity?: number }[] =
    (part === 'taiko' ? song.tracks.taiko : song.tracks.sanba) ?? [];
  if (hits.length === 0) return out;
  // 機械的にならないよう音色違いを3種類ずつ用意
  const variants: Record<string, Float32Array[]> = {};
  for (let v = 0; v < 3; v++) {
    (variants.don ??= []).push(synthTaikoDon(sr, 7 + v * 31));
    (variants.ka ??= []).push(synthTaikoKa(sr, 11 + v * 31));
    (variants.cha ??= []).push(synthSanba(sr, 'cha', 23 + v * 31));
    (variants.chi ??= []).push(synthSanba(sr, 'chi', 29 + v * 31));
  }
  const rng = makeRng(hashString(`${song.id}:${part}:var`));
  const items = humanizeEvents(hits, ctx, part, 0.75);
  const picks = items.map(() => Math.floor(rng() * 3));
  items.forEach(({ ev, offset, vel }, i) => {
    const buf = variants[ev.sound]?.[picks[i]];
    if (!buf) throw new Error(`${part}: 未対応の音色 "${ev.sound}"`);
    for (let pass = 0; pass < 2; pass++) addBuffer(out, pass * timing.loopSamples + offset, buf, vel);
  });
  return out;
}

function renderBass(ctx: PartContext): Float32Array {
  const { song, sr, timing } = ctx;
  const out = new Float32Array(ctx.bufLen);
  const items = humanizeEvents(song.tracks.bass ?? [], ctx, 'bass', 0.8);
  for (const { ev, offset, vel } of items) {
    const midi = parseNoteName(ev.note);
    if (midi === null) throw new Error(`ベース: 音名を解釈できません "${ev.note}"`);
    const buf = synthBass(midiToFreq(midi), ev.length * timing.stepSec * 0.95, sr, vel);
    for (let pass = 0; pass < 2; pass++) addBuffer(out, pass * timing.loopSamples + offset, buf, 1);
  }
  return out;
}

function renderChords(ctx: PartContext): Float32Array {
  const { song, sr, timing } = ctx;
  const out = new Float32Array(ctx.bufLen);
  const items = humanizeEvents(song.tracks.chords ?? [], ctx, 'chords', 0.6);
  items.forEach(({ ev, offset, vel }, i) => {
    const freqs = voiceChord(ev.chord).map(midiToFreq);
    const buf = synthPad(freqs, ev.length * timing.stepSec, sr, vel, 5 + i);
    for (let pass = 0; pass < 2; pass++) addBuffer(out, pass * timing.loopSamples + offset, buf, 1);
  });
  return out;
}

function hasEvents(song: Song, part: PartName): boolean {
  return (song.tracks[part]?.length ?? 0) > 0;
}

// ---------------------------------------------------------------------
// メイン
// ---------------------------------------------------------------------
export function renderSong(song: Song, overrides: RenderOverrides = {}, sr = SAMPLE_RATE): RenderResult {
  const t0 = Date.now();
  const bpm = overrides.bpm ?? song.bpm;
  if (!(bpm >= 30 && bpm <= 300)) throw new Error(`BPM が範囲外です: ${bpm}`);
  const timing = makeTiming(song, bpm, sr);
  const tailSamples = Math.round(4 * sr);
  const bufLen = timing.loopSamples * 2 + tailSamples;
  const bank = loadSampleBank(sr);
  const warnings: string[] = [];
  const ctx: PartContext = { song, timing, sr, bank, humanize: song.humanize ?? 0.3, warnings, bufLen };

  const totalSteps = song.bars * 16;
  for (const part of PART_NAMES) {
    for (const ev of (song.tracks[part] ?? []) as { step: number }[]) {
      if (ev.step < 0 || ev.step >= totalSteps) {
        warnings.push(`${part}: step ${ev.step} がループ範囲 0〜${totalSteps - 1} の外です`);
        break;
      }
    }
  }

  const stems: Partial<Record<PartName, Stereo>> = {};
  for (const part of PART_NAMES) {
    const mix = { ...DEFAULT_MIX[part], ...song.mix?.[part], ...overrides.mix?.[part] };
    if (!hasEvents(song, part) || mix.mute) continue;
    const mono =
      part === 'sanshin'
        ? renderSanshin(ctx)
        : part === 'taiko' || part === 'sanba'
          ? renderDrums(ctx, part)
          : part === 'bass'
            ? renderBass(ctx)
            : renderChords(ctx);
    // 定位（コンスタントパワー）＋リバーブ
    const angle = ((Math.max(-1, Math.min(1, mix.pan)) + 1) * Math.PI) / 4;
    const level = mix.gain * PART_CALIBRATION[part];
    const gl = Math.cos(angle) * Math.SQRT2 * level;
    const gr = Math.sin(angle) * Math.SQRT2 * level;
    const wet = mix.reverb > 0 ? applyReverb(mono, sr, song.reverbSize ?? 0.5) : null;
    const L = new Float32Array(timing.loopSamples);
    const R = new Float32Array(timing.loopSamples);
    const off = timing.loopSamples; // 2周目の頭から1周分を切り出す
    const wg = mix.reverb * level * 3;
    for (let i = 0; i < timing.loopSamples; i++) {
      const x = mono[off + i];
      L[i] = x * gl + (wet ? wet.L[off + i] * wg : 0);
      R[i] = x * gr + (wet ? wet.R[off + i] * wg : 0);
    }
    stems[part] = { L, R };
  }

  // マスター = パートの合計。ピークを -1dBFS 付近に揃え、同じ倍率をパートにも掛ける
  //（パート別WAVを全部重ねるとマスターと一致する）
  const master: Stereo = { L: new Float32Array(timing.loopSamples), R: new Float32Array(timing.loopSamples) };
  for (const s of Object.values(stems)) {
    for (let i = 0; i < timing.loopSamples; i++) {
      master.L[i] += s!.L[i];
      master.R[i] += s!.R[i];
    }
  }
  let peak = 0;
  for (let i = 0; i < timing.loopSamples; i++) peak = Math.max(peak, Math.abs(master.L[i]), Math.abs(master.R[i]));
  const g = peak > 0 ? Math.min(8, 0.89 / peak) : 1;
  for (const s of [master, ...Object.values(stems)]) {
    for (let i = 0; i < timing.loopSamples; i++) {
      s!.L[i] *= g;
      s!.R[i] *= g;
    }
  }
  if (bank.status.errors.length) {
    for (const e of bank.status.errors) warnings.push(`サンプル読み込み失敗 ${e.file}: ${e.message}`);
  }

  return {
    song,
    bpm,
    sampleRate: sr,
    loopSamples: timing.loopSamples,
    durationSec: timing.loopSec,
    stems,
    master,
    warnings,
    sampleStatus: bank.status,
    renderMs: Date.now() - t0,
  };
}

// ---------------------------------------------------------------------
// WAV 書き出し
// ---------------------------------------------------------------------
function toInt16(x: Float32Array): Int16Array {
  const out = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const v = Math.max(-1, Math.min(1, x[i]));
    out[i] = Math.round(v < 0 ? v * 32768 : v * 32767);
  }
  return out;
}

export function encodeWav(s: Stereo, sr: number): Buffer {
  const wav = new WaveFile();
  wav.fromScratch(2, sr, '16', [toInt16(s.L), toInt16(s.R)]);
  return Buffer.from(wav.toBuffer());
}

export function writeWav(file: string, s: Stereo, sr: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodeWav(s, sr));
}

export interface WrittenFiles {
  master: string;
  stems: Partial<Record<PartName, string>>;
}

/** output/<id>.wav と output/<id>/<part>.wav を書き出す */
export function writeRenderResult(result: RenderResult, outDir = 'output', withStems = true): WrittenFiles {
  const id = result.song.id;
  const master = path.join(outDir, `${id}.wav`);
  writeWav(master, result.master, result.sampleRate);
  const stems: Partial<Record<PartName, string>> = {};
  if (withStems) {
    const dir = path.join(outDir, id);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) if (f.endsWith('.wav')) fs.rmSync(path.join(dir, f));
    for (const [part, s] of Object.entries(result.stems)) {
      const file = path.join(dir, `${part}.wav`);
      writeWav(file, s!, result.sampleRate);
      stems[part as PartName] = file;
    }
  }
  return { master, stems };
}

/** UI のフェーダー設定でパートを混ぜ直す（音量倍率・ミュート・ソロ） */
export function remixStems(
  result: RenderResult,
  settings: Partial<Record<PartName, { gain?: number; mute?: boolean; solo?: boolean }>>,
): Stereo {
  const n = result.loopSamples;
  const out: Stereo = { L: new Float32Array(n), R: new Float32Array(n) };
  const anySolo = Object.values(settings).some((s) => s?.solo);
  for (const [part, s] of Object.entries(result.stems)) {
    const st = settings[part as PartName] ?? {};
    if (st.mute || (anySolo && !st.solo)) continue;
    const g = st.gain ?? 1;
    for (let i = 0; i < n; i++) {
      out.L[i] += s!.L[i] * g;
      out.R[i] += s!.R[i] * g;
    }
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out.L[i]), Math.abs(out.R[i]));
  if (peak > 0.99) {
    const g = 0.99 / peak;
    for (let i = 0; i < n; i++) {
      out.L[i] *= g;
      out.R[i] *= g;
    }
  }
  return out;
}
