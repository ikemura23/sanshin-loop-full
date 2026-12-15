// =====================================================================
//  音名・工工四 → MIDI番号 → 三線サンプルファイル の解決
// =====================================================================
import type { Chindami, KeyName, Kunkunshi, Pitch, ScaleType } from './types.ts';

// ---------------------------------------------------------------------
// 音名 <-> MIDI
// ---------------------------------------------------------------------
const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const PC_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const PC_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const PC_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** "C3" "Bb3" "A#3" "B♭3" "f#4" → MIDI番号（C4 = 60）。解釈できなければ null */
export function parseNoteName(name: string): number | null {
  const m = /^\s*([A-Ga-g])([#♯b♭]*)(-?\d)\s*$/.exec(name);
  if (!m) return null;
  let pc = LETTER_PC[m[1].toUpperCase()];
  for (const acc of m[2]) pc += acc === '#' || acc === '♯' ? 1 : -1;
  const octave = Number(m[3]);
  return (octave + 1) * 12 + pc;
}

/** "C" "F#" "Bb" → ピッチクラス 0〜11。解釈できなければ null */
export function parsePitchClass(name: string): number | null {
  const midi = parseNoteName(`${name.trim()}4`);
  return midi === null ? null : ((midi % 12) + 12) % 12;
}

export function midiToName(midi: number): string {
  const pc = ((midi % 12) + 12) % 12;
  return `${PC_NAMES[pc]}${Math.floor(midi / 12) - 1}`;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// ---------------------------------------------------------------------
// 調弦と工工四
// ---------------------------------------------------------------------
export type SanshinString = 'otoko' | 'naka' | 'mii'; // 男弦・中弦・女弦

/** 各調弦の開放弦（MIDI）。基準は本調子 C3-F3-C4 */
export const CHINDAMI_TUNING: Record<Chindami, Record<SanshinString, number>> = {
  honchoshi: { otoko: 48, naka: 53, mii: 60 }, // C3 F3 C4
  niage: { otoko: 48, naka: 55, mii: 60 }, //     C3 G3 C4（中弦を全音上げる）
  sansage: { otoko: 48, naka: 53, mii: 58 }, //   C3 F3 Bb3（女弦を全音下げる）
  ichiage: { otoko: 50, naka: 53, mii: 60 }, //   D3 F3 C4（男弦を全音上げる）
};

export const CHINDAMI_NAMES: Record<Chindami, string> = {
  honchoshi: '本調子',
  niage: '二揚げ',
  sansage: '三下げ',
  ichiage: '一揚げ',
};

export const CHINDAMI_LIST = Object.keys(CHINDAMI_TUNING) as Chindami[];

/** "本調子 (C3-F3-C4)" のような表示用ラベル。tuningShift で全体を移調した音で表示する */
export function chindamiLabel(chindami: Chindami, tuningShift = 0): string {
  const t = CHINDAMI_TUNING[chindami];
  const notes = [t.otoko, t.naka, t.mii].map((m) => midiToName(m + tuningShift)).join('-');
  return `${CHINDAMI_NAMES[chindami]} (${notes})`;
}

/** 後方互換: 移調なしのラベル */
export const CHINDAMI_LABELS = Object.fromEntries(CHINDAMI_LIST.map((c) => [c, chindamiLabel(c)])) as Record<Chindami, string>;

/**
 * 工工四の勘所（押さえる位置）。弦と開放弦からの半音数。
 * 位置は調弦が変わっても同じなので、鳴る音は調弦によって変わる。
 * 本調子での音: 合C3 乙D3 老E3 / 四F3 上G3 中A3 尺B3 / 工C4 五D4 六E4 七F4 八G4 九A4
 * これ以外の位置（半音の勘所や C5 まで）は "女12" のような勘所記法で書く（resolvePitch 参照）。
 */
export const KUNKUNSHI_POSITIONS: Record<Kunkunshi, { string: SanshinString; offset: number }> = {
  合: { string: 'otoko', offset: 0 },
  乙: { string: 'otoko', offset: 2 },
  老: { string: 'otoko', offset: 4 },
  四: { string: 'naka', offset: 0 },
  上: { string: 'naka', offset: 2 },
  中: { string: 'naka', offset: 4 },
  尺: { string: 'naka', offset: 6 },
  工: { string: 'mii', offset: 0 },
  五: { string: 'mii', offset: 2 },
  六: { string: 'mii', offset: 4 },
  七: { string: 'mii', offset: 5 },
  八: { string: 'mii', offset: 7 },
  九: { string: 'mii', offset: 9 },
};

export const KUNKUNSHI_SYMBOLS = Object.keys(KUNKUNSHI_POSITIONS) as Kunkunshi[];

const STRING_PREFIX: Record<string, SanshinString> = { 男: 'otoko', 中: 'naka', 女: 'mii' };
/** 勘所記法: 弦（男・中・女）＋開放弦からの半音数（0〜12）。例: "女12" "男3" "中5" */
const POSITION_RE = /^([男中女])(\d{1,2})$/;

export function isKunkunshi(p: string): p is Kunkunshi {
  return p in KUNKUNSHI_POSITIONS;
}

/** 勘所記法 "女12" → { string, offset }。違えば null */
export function parsePosition(p: string): { string: SanshinString; offset: number } | null {
  const m = POSITION_RE.exec(p);
  if (!m) return null;
  const offset = Number(m[2]);
  if (offset > 12) return null;
  return { string: STRING_PREFIX[m[1]], offset };
}

/** 三線パートに書ける音トークンか（音名・工工四・勘所記法） */
export function isPitchToken(p: string): boolean {
  return isKunkunshi(p) || parsePosition(p) !== null || parseNoteName(p) !== null;
}

export function kunkunshiToMidi(symbol: Kunkunshi, chindami: Chindami, tuningShift = 0): number {
  const pos = KUNKUNSHI_POSITIONS[symbol];
  return CHINDAMI_TUNING[chindami][pos.string] + pos.offset + tuningShift;
}

/** 調弦ごとの工工四 → 音名の早見表 */
export function kunkunshiTable(chindami: Chindami, tuningShift = 0): Record<Kunkunshi, string> {
  const out = {} as Record<Kunkunshi, string>;
  for (const s of KUNKUNSHI_SYMBOLS) out[s] = midiToName(kunkunshiToMidi(s, chindami, tuningShift));
  return out;
}

/**
 * 音名・工工四記号・勘所記法を MIDI 番号へ。
 * 工工四と勘所記法は調弦（＋tuningShift 半音の移調）に従い、音名はそのままの高さで鳴る。
 */
export function resolvePitch(pitch: Pitch, chindami: Chindami, tuningShift = 0): number {
  const p = pitch.trim();
  if (isKunkunshi(p)) return kunkunshiToMidi(p, chindami, tuningShift);
  const pos = parsePosition(p);
  if (pos) return CHINDAMI_TUNING[chindami][pos.string] + pos.offset + tuningShift;
  const midi = parseNoteName(p);
  if (midi === null) throw new Error(`音程を解釈できません: "${pitch}"（音名 "C#4"、工工四 "工"、勘所 "女12" のいずれかで指定）`);
  return midi;
}

// ---------------------------------------------------------------------
// 三線サンプルファイル
// ---------------------------------------------------------------------
export interface SampleFileInfo {
  midi: number;
  name: string;
  file: string;
}

function sampleFile(midi: number, num: number): SampleFileInfo {
  const pc = midi % 12;
  const octave = Math.floor(midi / 12) - 1;
  const fileName = PC_NAMES_SHARP[pc].replace('#', 's');
  return {
    midi,
    name: `${PC_NAMES_SHARP[pc]}${octave}`,
    file: `sanshin_chroma_${String(num).padStart(2, '0')}_${fileName}${octave}.wav`,
  };
}

/**
 * 保有サンプル29音（低い順）。ファイル名の "s" はシャープ。
 * 01〜25 が C3〜C5 の半音すべて、26〜29 が追加の A2・B2・C#5・D5。
 * A#2 だけは無いので、隣のサンプルをピッチシフトして鳴らす。
 */
export const SANSHIN_SAMPLE_FILES: SampleFileInfo[] = [
  ...Array.from({ length: 25 }, (_, i) => sampleFile(48 + i, i + 1)),
  sampleFile(45, 26), // A2
  sampleFile(47, 27), // B2
  sampleFile(73, 28), // C#5
  sampleFile(74, 29), // D5
].sort((a, b) => a.midi - b.midi);

/** 保有サンプルの最低音〜最高音（A2〜D5）。この中でも A#2 はサンプルが無い */
export const SAMPLE_RANGE = { low: 45, high: 74 } as const;

const SAMPLE_MIDIS = new Set(SANSHIN_SAMPLE_FILES.map((s) => s.midi));
/** その音程の実サンプルがあるか（ピッチシフトなしで鳴るか） */
export function hasSample(midi: number): boolean {
  return SAMPLE_MIDIS.has(midi);
}

export interface SampleResolution {
  /** 目標の MIDI 番号 */
  midi: number;
  /** 使うサンプル */
  sample: SampleFileInfo;
  /** ピッチシフト量（半音）。0 ならそのまま再生 */
  shift: number;
  /** 再生速度比 = 2^(shift/12) */
  ratio: number;
  exact: boolean;
  outOfRange: boolean;
}

/**
 * MIDI 番号から使うサンプルを決める。
 * 完全一致のファイルがあればそれを、無ければ最も近い音程のファイルをピッチシフトする
 * （全サンプルがそろっていれば、ピッチシフトするのは A#2 と、音域外の G#2 以下・D#5 以上だけ）。
 * 距離が同じなら下の音を上げる方を選ぶ（上げる方が音色が自然なため）。
 * @param available 実際に存在するサンプルの MIDI 番号（省略時は保有サンプルすべて）
 */
export function resolveSampleForMidi(midi: number, available?: Iterable<number>): SampleResolution | null {
  const avail = new Set(available ?? SANSHIN_SAMPLE_FILES.map((s) => s.midi));
  const candidates = SANSHIN_SAMPLE_FILES.filter((s) => avail.has(s.midi));
  if (candidates.length === 0) return null;
  let best = candidates[0];
  for (const c of candidates) {
    const d = Math.abs(c.midi - midi);
    const bd = Math.abs(best.midi - midi);
    if (d < bd || (d === bd && c.midi < best.midi)) best = c;
  }
  const shift = midi - best.midi;
  return {
    midi,
    sample: best,
    shift,
    ratio: Math.pow(2, shift / 12),
    exact: shift === 0,
    outOfRange: midi < SAMPLE_RANGE.low || midi > SAMPLE_RANGE.high,
  };
}

/** 音名・工工四から直接サンプルファイルを解決する。例: "A#3" → sanshin_chroma_11_As3.wav */
export function resolveSample(pitch: Pitch, chindami: Chindami = 'honchoshi', available?: Iterable<number>) {
  return resolveSampleForMidi(resolvePitch(pitch, chindami), available);
}

// ---------------------------------------------------------------------
// 調（主音）と音階
// ---------------------------------------------------------------------
/** 各音階の構成音（主音からの半音数） */
export const SCALES: Record<ScaleType, number[]> = {
  ryukyu: [0, 4, 5, 7, 11], //            琉球音階     1 3 4 5 7
  ritsu: [0, 2, 5, 7, 9], //              律音階       1 2 4 5 6
  minyo: [0, 3, 5, 7, 10], //             民謡音階     1 b3 4 5 b7
  miyakobushi: [0, 1, 5, 7, 8], //        都節音階     1 b2 4 5 b6
  yonanuki_major: [0, 2, 4, 7, 9], //     ヨナ抜き長音階 1 2 3 5 6
  yonanuki_minor: [0, 2, 3, 7, 8], //     ヨナ抜き短音階 1 2 b3 5 b6
  pops: [0, 2, 4, 5, 7, 9, 11], //        琉球ポップス（骨格は琉球音階、2・6 は経過音）
  major: [0, 2, 4, 5, 7, 9, 11], //       長調
  minor: [0, 2, 3, 5, 7, 8, 10], //       短調（自然短音階）
  harmonic_minor: [0, 2, 3, 5, 7, 8, 11], // 和声的短音階
};

export const SCALE_NAMES: Record<ScaleType, string> = {
  ryukyu: '琉球音階',
  ritsu: '律音階',
  minyo: '民謡音階',
  miyakobushi: '都節音階',
  yonanuki_major: 'ヨナ抜き長音階',
  yonanuki_minor: 'ヨナ抜き短音階',
  pops: '琉球ポップス',
  major: '長調',
  minor: '短調',
  harmonic_minor: '和声的短音階',
};

export const SCALE_LIST = Object.keys(SCALES) as ScaleType[];

/** フラット系で書く調（ピッチクラス） */
const FLAT_KEYS = new Set([0, 5, 10, 3, 8, 1, 6]); // C F Bb Eb Ab Db Gb（C は短調・都節で b を使うため）

export function keyToPc(key: KeyName | undefined): number {
  if (!key) return 0;
  const pc = parsePitchClass(key);
  if (pc === null) throw new Error(`key を解釈できません: "${key}"（"C" "F#" "Bb" など）`);
  return pc;
}

/** 調と音階から構成音の音名を並べる。例: scaleNotes('ryukyu', 'D') → ['D','F#','G','A','C#'] */
export function scaleNotes(scale: ScaleType, key: KeyName = 'C'): string[] {
  const tonic = keyToPc(key);
  const names = key.includes('b') || (FLAT_KEYS.has(tonic) && !key.includes('#')) ? PC_NAMES_FLAT : PC_NAMES_SHARP;
  return SCALES[scale].map((iv) => names[(tonic + iv) % 12]);
}

/** "琉球音階 / 主音 D (D F# G A C#)" のような表示用ラベル */
export function scaleLabel(scale: ScaleType, key: KeyName = 'C'): string {
  return `${SCALE_NAMES[scale]} / 主音 ${key} (${scaleNotes(scale, key).join(' ')})`;
}

/** 後方互換: 主音 C のラベル */
export const SCALE_LABELS = Object.fromEntries(SCALE_LIST.map((s) => [s, scaleLabel(s)])) as Record<ScaleType, string>;

export function inScale(midi: number, scale: ScaleType, key: KeyName = 'C'): boolean {
  const rel = (((midi - keyToPc(key)) % 12) + 12) % 12;
  return SCALES[scale].includes(rel);
}
