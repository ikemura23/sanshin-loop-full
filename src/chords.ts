// =====================================================================
//  コードネームの解析とボイシング
// =====================================================================
import { parseNoteName } from './sanshinMap.ts';

const QUALITIES: Record<string, number[]> = {
  '': [0, 4, 7],
  maj: [0, 4, 7],
  M: [0, 4, 7],
  m: [0, 3, 7],
  min: [0, 3, 7],
  '5': [0, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  M7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  mM7: [0, 3, 7, 11],
  '9': [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  '7sus4': [0, 5, 7, 10],
  dim: [0, 3, 6],
  m7b5: [0, 3, 6, 10],
  aug: [0, 4, 8],
};

export interface ParsedChord {
  /** ルートのピッチクラス（C = 0） */
  root: number;
  intervals: number[];
  /** 分数コードのベース音ピッチクラス（"C/E" の E） */
  bass: number;
}

export function parseChord(name: string): ParsedChord {
  const [main, slash] = name.trim().split('/');
  const m = /^([A-G])([#b♯♭]?)(.*)$/.exec(main);
  if (!m) throw new Error(`コードネームを解釈できません: "${name}"`);
  const root = ((parseNoteName(`${m[1]}${m[2]}4`)! % 12) + 12) % 12;
  const intervals = QUALITIES[m[3]];
  if (!intervals) throw new Error(`未対応のコード種類: "${name}"（対応: ${Object.keys(QUALITIES).filter(Boolean).join(' ')}）`);
  let bass = root;
  if (slash) {
    const b = parseNoteName(`${slash}4`);
    if (b === null) throw new Error(`分数コードのベース音を解釈できません: "${name}"`);
    bass = ((b % 12) + 12) % 12;
  }
  return { root, intervals, bass };
}

/** パッド用のクローズボイシング（E3〜C5 付近に収める）。MIDI番号の配列 */
export function voiceChord(name: string, low = 52): number[] {
  const c = parseChord(name);
  const base = 48 + c.root;
  const notes = c.intervals.map((iv) => {
    let n = base + iv;
    while (n < low) n += 12;
    while (n > low + 19) n -= 12;
    return n;
  });
  return [...new Set(notes)].sort((a, b) => a - b);
}

/** ベース用のルート音 MIDI（Ab1〜G2 の範囲） */
export function bassRootMidi(pc: number): number {
  return pc > 7 ? 24 + pc : 36 + pc;
}
