// =====================================================================
//  作曲ヘルパー: テキスト記法から各トラックのイベント配列を作る
//
//  共通の記法（空白区切り。1トークン = grid ステップ。既定 grid=2 で8分音符）
//    "|"        小節線（読みやすさのためだけ。無視される）
//    "."        休符
//    "-"        直前の音を伸ばす
//    "[a b]"    1スロットを等分（grid=2 なら16分×2）。"[a b c d]" は grid=4 で16分×4
//  三線 melody() の音トークン
//    音名 "C4" "Bb3" または 工工四 "工" "四" など
//    前置 "u:" = 打音, "k:" = 掛音   例: "u:E4" "k:上"
//    後置 ">" = アクセント（強く）, "_" = 弱く   例: "C4>" "u:B3_"
// =====================================================================
import { bassRootMidi, parseChord } from './chords.ts';
import { isPitchToken, midiToName, parseNoteName } from './sanshinMap.ts';
import type {
  Articulation,
  ChordEvent,
  DrumHit,
  PitchedNote,
  SanbaSound,
  SanshinNote,
  TaikoSound,
} from './types.ts';

export const STEPS_PER_BAR = 16;
/** n小節ぶんのステップ数 */
export const bars = (n: number) => n * STEPS_PER_BAR;

interface Slot {
  step: number;
  len: number;
  token: string;
}

/** 記法を (開始ステップ, 長さ, トークン) の列に展開する */
function tokenize(src: string, grid: number, start: number): Slot[] {
  const slots: Slot[] = [];
  let step = start;
  let barLines = 0;
  const re = /\[[^\]]*\]|\||[^\s|]+/g;
  for (const m of src.matchAll(re)) {
    const tok = m[0];
    if (tok === '|') {
      // 小節線の位置チェック: 小節の長さがずれていたら教える
      const rel = step - start;
      if (rel % STEPS_PER_BAR !== 0) {
        const near = src.slice(Math.max(0, m.index! - 40), m.index!).replace(/\s+/g, ' ');
        throw new Error(
          `小節の長さがずれています（${barLines}本目の "|" の位置が ${rel} ステップ。16の倍数であるべき）: …${near}|`,
        );
      }
      barLines++;
      continue;
    }
    if (tok.startsWith('[')) {
      const inner = tok.slice(1, -1).trim().split(/\s+/).filter(Boolean);
      if (inner.length === 0) throw new Error(`空のグループ: ${tok}`);
      const sub = grid / inner.length;
      if (!Number.isInteger(sub)) {
        throw new Error(`グループ ${tok} は grid=${grid} を ${inner.length} 等分できません（grid を増やしてください）`);
      }
      for (const t of inner) {
        slots.push({ step, len: sub, token: t });
        step += sub;
      }
    } else {
      slots.push({ step, len: grid, token: tok });
      step += grid;
    }
  }
  return slots;
}

export interface PatternOptions {
  /** 1トークンのステップ数。1=16分, 2=8分（既定）, 4=4分 */
  grid?: number;
  /** 開始ステップ（既定 0） */
  start?: number;
  /** 既定ベロシティ（既定 0.8） */
  velocity?: number;
}

interface ParsedNoteToken {
  pitch: string;
  articulation: Articulation;
  velocity: number;
}

function parseNoteToken(tok: string, baseVel: number): ParsedNoteToken {
  let t = tok;
  let articulation: Articulation = 'normal';
  if (t.startsWith('u:')) {
    articulation = 'uchi';
    t = t.slice(2);
  } else if (t.startsWith('k:')) {
    articulation = 'kake';
    t = t.slice(2);
  }
  let velocity = baseVel;
  while (t.endsWith('>') || t.endsWith('_')) {
    velocity += t.endsWith('>') ? 0.15 : -0.2;
    t = t.slice(0, -1);
  }
  if (!isPitchToken(t)) {
    throw new Error(`音トークンを解釈できません: "${tok}"`);
  }
  return { pitch: t, articulation, velocity: Math.max(0.05, Math.min(1, velocity)) };
}

/** 汎用: 記法 → ノート列（"-" で伸ばし、"." で切る） */
function parseLine<T extends { step: number; length: number }>(
  src: string,
  opts: PatternOptions,
  make: (tok: string, step: number, len: number) => T,
): T[] {
  const grid = opts.grid ?? 2;
  const out: T[] = [];
  let last: T | null = null;
  for (const s of tokenize(src, grid, opts.start ?? 0)) {
    if (s.token === '-') {
      if (last) last.length += s.len;
    } else if (s.token === '.') {
      last = null;
    } else {
      last = make(s.token, s.step, s.len);
      out.push(last);
    }
  }
  return out;
}

/** 三線のメロディ */
export function melody(src: string, opts: PatternOptions = {}): SanshinNote[] {
  return parseLine(src, opts, (tok, step, length) => {
    const p = parseNoteToken(tok, opts.velocity ?? 0.8);
    return { step, length, pitch: p.pitch, articulation: p.articulation, velocity: p.velocity };
  });
}

/** ベースライン（音名のみ。"C2" "G1" など） */
export function bassline(src: string, opts: PatternOptions = {}): PitchedNote[] {
  return parseLine(src, opts, (tok, step, length) => {
    const p = parseNoteToken(tok, opts.velocity ?? 0.8);
    return { step, length, note: p.pitch, velocity: p.velocity };
  });
}

/** 打楽器パターン共通。大文字はアクセント */
function drumLine<S extends string>(src: string, map: Record<string, S>, opts: PatternOptions): DrumHit<S>[] {
  const grid = opts.grid ?? 1;
  const base = opts.velocity ?? 0.75;
  const out: DrumHit<S>[] = [];
  for (const s of tokenize(src, grid, opts.start ?? 0)) {
    if (s.token === '.' || s.token === '-') continue;
    const key = s.token.toLowerCase();
    const sound = map[key];
    if (!sound) throw new Error(`打楽器トークン "${s.token}" は未定義です（使えるのは ${Object.keys(map).join(', ')}）`);
    const accent = s.token !== key;
    out.push({ step: s.step, sound, velocity: Math.min(1, accent ? base + 0.25 : base) });
  }
  return out;
}

/** 島太鼓: d = ドン, k = カッ。既定 grid=1（16分）。例 "D . . . k . . . D . d . k . . ." */
export function taiko(src: string, opts: PatternOptions = {}): DrumHit<TaikoSound>[] {
  return drumLine(src, { d: 'don', k: 'ka' }, opts);
}

/** 三板: c = チャッ, x = チッ。既定 grid=1（16分） */
export function sanba(src: string, opts: PatternOptions = {}): DrumHit<SanbaSound>[] {
  return drumLine(src, { c: 'cha', x: 'chi' }, opts);
}

/**
 * コード進行。"|" で小節を区切り、1小節内の複数コードは等分する。"-" は直前のコードを延長。
 * 例: "| Fmaj7 | G | Em7 Am7 | Dm7 - G7 - |"
 */
export function progression(src: string, opts: { start?: number; stepsPerBar?: number; velocity?: number } = {}): ChordEvent[] {
  const spb = opts.stepsPerBar ?? STEPS_PER_BAR;
  const barsSrc = src.split('|').map((b) => b.trim()).filter(Boolean);
  const out: ChordEvent[] = [];
  let step = opts.start ?? 0;
  for (const b of barsSrc) {
    const toks = b.split(/\s+/);
    const len = spb / toks.length;
    if (!Number.isInteger(len)) throw new Error(`小節 "${b}" を ${toks.length} 等分できません`);
    for (const t of toks) {
      if (t === '-' || t === '%') {
        if (out.length) out[out.length - 1].length += len;
      } else {
        parseChord(t); // 検証
        out.push({ step, length: len, chord: t, velocity: opts.velocity });
      }
      step += len;
    }
  }
  return out;
}

/**
 * コード進行からベースを自動生成する。
 * rhythm はコードごとに頭から繰り返す1小節分のパターン（grid=2 なら8トークン）:
 *   "R" ルート, "5" 5度, "8" 1オクターブ上, "3" 3度, "b7" 短7度, "." 休符, "-" 伸ばす
 * 例: "R - . R 5 - R ."
 */
export function bassFromChords(chords: ChordEvent[], rhythm = 'R - . R 5 - 8 .', opts: PatternOptions = {}): PitchedNote[] {
  const grid = opts.grid ?? 2;
  const vel = opts.velocity ?? 0.8;
  const pattern = tokenize(rhythm, grid, 0);
  const patLen = pattern.reduce((a, s) => a + s.len, 0);
  const out: PitchedNote[] = [];
  for (const ch of chords) {
    const c = parseChord(ch.chord);
    const root = bassRootMidi(c.bass);
    const third = root + (c.intervals.includes(3) ? 3 : 4);
    const degree: Record<string, number> = { R: root, '5': root + 7, '8': root + 12, '3': third, b7: root + 10 };
    let last: PitchedNote | null = null;
    for (let off = 0; off < ch.length; off += patLen) {
      for (const s of pattern) {
        const step = ch.step + off + s.step;
        if (step >= ch.step + ch.length) break;
        if (s.token === '-') {
          if (last) last.length += s.len;
          continue;
        }
        if (s.token === '.') {
          last = null;
          continue;
        }
        const accent = s.token.endsWith('>');
        const key = s.token.replace(/>$/, '');
        const midi = degree[key];
        if (midi === undefined) throw new Error(`bassFromChords: 未対応のトークン "${s.token}"`);
        last = { step, length: s.len, note: midiToName(midi), velocity: Math.min(1, accent ? vel + 0.15 : vel) };
        out.push(last);
      }
    }
  }
  // コード境界をまたぐ音は切る
  for (const n of out) {
    const ch = chords.find((c) => n.step >= c.step && n.step < c.step + c.length);
    if (ch) n.length = Math.min(n.length, ch.step + ch.length - n.step);
  }
  return out;
}

/** パターンを繰り返す。everySteps ごとに times 回 */
export function repeat<T extends { step: number }>(events: T[], times: number, everySteps: number): T[] {
  const out: T[] = [];
  for (let i = 0; i < times; i++) for (const e of events) out.push({ ...e, step: e.step + i * everySteps });
  return out;
}

/** 開始位置をずらす */
export function shift<T extends { step: number }>(events: T[], steps: number): T[] {
  return events.map((e) => ({ ...e, step: e.step + steps }));
}
