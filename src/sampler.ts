// =====================================================================
//  三線サンプル読み込み（samples/sanshin/*.wav）
//  ファイルの更新時刻を見てキャッシュするので、配置・差し替えは自動で反映される。
// =====================================================================
import fs from 'node:fs';
import path from 'node:path';
import wavefile from 'wavefile';
import { SANSHIN_SAMPLE_FILES, midiToFreq, resolveSampleForMidi } from './sanshinMap.ts';
import { synthSanshinPluck } from './synth.ts';

const { WaveFile } = wavefile as unknown as { WaveFile: typeof import('wavefile').WaveFile };

export const DEFAULT_SAMPLE_DIR = path.resolve(process.env.SANSHIN_SAMPLE_DIR ?? 'samples/sanshin');

export interface LoadedSample {
  midi: number;
  file: string;
  data: Float32Array;
}

export interface SampleBankStatus {
  dir: string;
  loaded: string[];
  missing: string[];
  errors: { file: string; message: string }[];
  /** 定義されているサンプルの数（25） */
  total: number;
  mode: 'samples' | 'partial' | 'fallback';
}

interface CacheEntry {
  mtimeMs: number;
  size: number;
  sr: number;
  sample: LoadedSample;
}
const cache = new Map<string, CacheEntry>();

/** WAV を読み込み、モノラル float・指定サンプルレートに統一する */
export function readWavMono(filePath: string, sr: number): Float32Array {
  const wav = new WaveFile(fs.readFileSync(filePath));
  const fmt = wav.fmt as { audioFormat: number; sampleRate: number; numChannels: number; bitsPerSample: number };
  // 高速経路: サンプルレートが一致する非圧縮PCM/floatは自前でデコードする
  // （wavefile の toBitDepth/getSamples は1ファイル数百msかかるため）
  const fast = decodePcmMono(wav, fmt);
  if (fast && fmt.sampleRate === sr) return fast;
  // 圧縮形式（ADPCM 等）は wavefile がデコードできるものだけ対応
  if (fmt.audioFormat === 17) wav.fromIMAADPCM();
  else if (fmt.audioFormat === 6) wav.fromALaw();
  else if (fmt.audioFormat === 7) wav.fromMuLaw();
  wav.toBitDepth('32f');
  if (fmt.sampleRate !== sr) wav.toSampleRate(sr, { method: 'cubic' });
  // getSamples はモノラルなら1本の配列、多チャンネルなら配列の配列を返す
  const raw = wav.getSamples(false, Float64Array) as unknown;
  // （変換後に fmt の値が変わることがあるので配列かどうかで判定する。TypedArray は Array.isArray で false）
  const list = (Array.isArray(raw) ? raw : [raw]) as Float64Array[];
  const n = list[0].length;
  const mono = new Float32Array(n);
  for (const ch of list) for (let i = 0; i < n; i++) mono[i] += ch[i] / list.length;
  return mono;
}

/** 非圧縮 PCM（16/24/32bit整数, 32/64bit float）をモノラル float に。対象外なら null */
function decodePcmMono(
  wav: InstanceType<typeof WaveFile>,
  fmt: { audioFormat: number; numChannels: number; bitsPerSample: number },
): Float32Array | null {
  const bytes = (wav.data as { samples: Uint8Array }).samples;
  const extensible = fmt.audioFormat === 0xfffe;
  const isFloat = fmt.audioFormat === 3 || (extensible && wav.bitDepth.startsWith('32f'));
  const isInt = fmt.audioFormat === 1 || (extensible && !isFloat);
  const bits = fmt.bitsPerSample;
  if (!(isInt && (bits === 16 || bits === 24 || bits === 32)) && !(isFloat && (bits === 32 || bits === 64))) return null;
  const ch = fmt.numChannels;
  const bps = bits / 8;
  const n = Math.floor(bytes.length / (bps * ch));
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(n);
  const scale = 1 / ch;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let c = 0; c < ch; c++) {
      const o = (i * ch + c) * bps;
      let v: number;
      if (isFloat) v = bits === 32 ? dv.getFloat32(o, true) : dv.getFloat64(o, true);
      else if (bits === 16) v = dv.getInt16(o, true) / 32768;
      else if (bits === 24) v = ((dv.getUint8(o) | (dv.getUint8(o + 1) << 8) | (dv.getInt8(o + 2) << 16))) / 8388608;
      else v = dv.getInt32(o, true) / 2147483648;
      sum += v;
    }
    out[i] = sum * scale;
  }
  return out;
}

/** 頭の無音を詰め、ピークを揃え、末尾をフェードする */
function prepareSample(data: Float32Array, sr: number): Float32Array {
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  if (peak === 0) return data;
  const th = peak * 0.02;
  let start = 0;
  while (start < data.length && Math.abs(data[start]) < th) start++;
  start = Math.max(0, start - Math.floor(0.002 * sr));
  const out = data.slice(start);
  const g = 0.9 / peak;
  for (let i = 0; i < out.length; i++) out[i] *= g;
  const fade = Math.min(out.length, Math.floor(0.02 * sr));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  // 頭のクリック防止
  const fin = Math.min(out.length, 32);
  for (let i = 0; i < fin; i++) out[i] *= i / fin;
  return out;
}

export interface SampleBank {
  status: SampleBankStatus;
  /** 実ファイルがある MIDI 番号 → データ */
  samples: Map<number, LoadedSample>;
  sr: number;
}

export function loadSampleBank(sr: number, dir = DEFAULT_SAMPLE_DIR): SampleBank {
  const samples = new Map<number, LoadedSample>();
  const status: SampleBankStatus = { dir, loaded: [], missing: [], errors: [], total: SANSHIN_SAMPLE_FILES.length, mode: 'fallback' };
  for (const info of SANSHIN_SAMPLE_FILES) {
    const p = path.join(dir, info.file);
    let st: fs.Stats;
    try {
      st = fs.statSync(p);
    } catch {
      status.missing.push(info.file);
      continue;
    }
    const cached = cache.get(p);
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size && cached.sr === sr) {
      samples.set(info.midi, cached.sample);
      status.loaded.push(info.file);
      continue;
    }
    try {
      const data = prepareSample(readWavMono(p, sr), sr);
      const sample = { midi: info.midi, file: info.file, data };
      cache.set(p, { mtimeMs: st.mtimeMs, size: st.size, sr, sample });
      samples.set(info.midi, sample);
      status.loaded.push(info.file);
    } catch (e) {
      status.errors.push({ file: info.file, message: (e as Error).message });
      status.missing.push(info.file);
    }
  }
  status.mode = samples.size === 0 ? 'fallback' : samples.size === SANSHIN_SAMPLE_FILES.length ? 'samples' : 'partial';
  return { status, samples, sr };
}

const fallbackCache = new Map<string, Float32Array>();

export interface SanshinSource {
  data: Float32Array;
  /** 再生速度比（ピッチシフト） */
  ratio: number;
  label: string;
}

/**
 * 指定 MIDI を鳴らすための音源を返す。
 * - 実サンプルがあれば最も近い音程のものを ratio 付きで返す（リサンプリングでピッチシフト）
 * - 1つも無ければ合成プラック音をその音程で生成して返す
 */
export function getSanshinSource(bank: SampleBank, midi: number): SanshinSource {
  if (bank.samples.size > 0) {
    const res = resolveSampleForMidi(midi, bank.samples.keys())!;
    const s = bank.samples.get(res.sample.midi)!;
    return { data: s.data, ratio: res.ratio, label: res.exact ? s.file : `${s.file} ${res.shift > 0 ? '+' : ''}${res.shift}半音` };
  }
  const key = `${midi}@${bank.sr}`;
  let data = fallbackCache.get(key);
  if (!data) {
    data = synthSanshinPluck(midiToFreq(midi), bank.sr);
    fallbackCache.set(key, data);
  }
  return { data, ratio: 1, label: 'synth' };
}
