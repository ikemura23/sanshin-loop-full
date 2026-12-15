// =====================================================================
//  楽曲設計図（Song）の型定義
//  AI はこの型に沿って src/songs/<id>.ts を書く。
//  時間の単位はすべて「ステップ」= 16分音符。1小節 = 16ステップ（4/4拍子）。
// =====================================================================

/** 調弦（チンダミ）。男弦-中弦-女弦の開放弦（tuningShift で全体を移調できる） */
export type Chindami =
  | 'honchoshi' // 本調子: C3-F3-C4
  | 'niage' //     二揚げ: C3-G3-C4（中弦を全音上げる）
  | 'sansage' //   三下げ: C3-F3-Bb3（女弦を全音下げる）
  | 'ichiage'; //  一揚げ: D3-F3-C4（男弦を全音上げる）

/** 音階。構成音は主音（Song.key）からの相対で決まる */
export type ScaleType =
  | 'ryukyu' //          琉球音階: 1 3 4 5 7（C 主音なら C E F G B）
  | 'ritsu' //           律音階: 1 2 4 5 6（C D F G A）
  | 'minyo' //           民謡音階: 1 b3 4 5 b7（C Eb F G Bb）
  | 'miyakobushi' //     都節音階: 1 b2 4 5 b6（C Db F G Ab）
  | 'yonanuki_major' //  ヨナ抜き長音階: 1 2 3 5 6（C D E G A）
  | 'yonanuki_minor' //  ヨナ抜き短音階: 1 2 b3 5 b6（C D Eb G Ab）
  | 'pops' //            琉球ポップス: 長音階、骨格は琉球音階
  | 'major' //           長調
  | 'minor' //           短調（自然短音階）
  | 'harmonic_minor'; // 和声的短音階

/** 主音の音名（オクターブなし） */
export type KeyName =
  | 'C' | 'C#' | 'Db' | 'D' | 'D#' | 'Eb' | 'E' | 'F'
  | 'F#' | 'Gb' | 'G' | 'G#' | 'Ab' | 'A' | 'A#' | 'Bb' | 'B';

/** 工工四（クンクンシー）の記号 */
export type Kunkunshi = '合' | '乙' | '老' | '四' | '上' | '中' | '尺' | '工' | '五' | '六' | '七' | '八' | '九';

/** 勘所記法: 弦（男・中・女）＋開放弦からの半音数 0〜12。例: "女12"（本調子で C5）、"男3"（Eb3） */
export type PositionName = string;

/** 音名。"C3" "Bb3" "A#3" "F#3" など（オクターブ番号は C4 = 中央ド） */
export type NoteName = string;

/** 三線の音程指定。音名・工工四記号・勘所記法のどれでもよい（工工四と勘所は Song.chindami と tuningShift に従って解決） */
export type Pitch = NoteName | Kunkunshi | PositionName;

/** 三線の奏法 */
export type Articulation =
  | 'normal' // 通常（バチで弾く）
  | 'uchi' //   打音: 左手の指で弦を打って鳴らす。音量控えめ・アタックが丸い
  | 'kake'; //  掛音: 左手の指で弦を引っ掛けて鳴らす（プリングオフ）。短く軽い

export interface SanshinNote {
  /** 開始ステップ（0始まり、16分音符単位） */
  step: number;
  /** 長さ（ステップ数） */
  length: number;
  pitch: Pitch;
  articulation?: Articulation;
  /** 0〜1。省略時 0.8 */
  velocity?: number;
}

/** ベースなど音程のある汎用ノート */
export interface PitchedNote {
  step: number;
  length: number;
  note: NoteName;
  velocity?: number;
}

/** 島太鼓: don = 低い「ドン」（鼓面）, ka = 高い「カッ」（縁） */
export type TaikoSound = 'don' | 'ka';
/** 三板（サンバ）: cha = 乾いた「チャッ」, chi = 短く軽い「チッ」 */
export type SanbaSound = 'cha' | 'chi';

export interface DrumHit<S extends string = string> {
  step: number;
  sound: S;
  velocity?: number;
}

export interface ChordEvent {
  step: number;
  length: number;
  /** "C" "Am" "Fmaj7" "G7" "Csus4" "Em7" "Dm7" "Cadd9" "C6" "Bdim" "C5" など */
  chord: string;
  velocity?: number;
}

export type PartName = 'sanshin' | 'taiko' | 'sanba' | 'bass' | 'chords';
export const PART_NAMES: PartName[] = ['sanshin', 'taiko', 'sanba', 'bass', 'chords'];

export const PART_LABELS: Record<PartName, string> = {
  sanshin: '三線',
  taiko: '島太鼓',
  sanba: '三板',
  bass: 'ベース',
  chords: 'コード',
};

export interface TrackMix {
  /** 音量倍率（1.0 = 標準）。ベースを控えめに → 0.6 など */
  gain?: number;
  /** -1（左）〜 +1（右） */
  pan?: number;
  /** リバーブ送り量 0〜1 */
  reverb?: number;
  /** true でこのパートを鳴らさない */
  mute?: boolean;
}

export interface Song {
  /** 出力ファイル名になる。src/songs/ のファイル名（拡張子なし）と一致させる */
  id: string;
  title: string;
  description?: string;
  /** 'yaeyama' | 'ryukyu-pops' | 'minyo' | 'kachasi' など自由記述 */
  style: string;
  bpm: number;
  /** ループ1周の小節数 */
  bars: number;
  chindami: Chindami;
  /**
   * 調弦全体を何半音上げ下げするか（省略時 0）。工工四・勘所記法の音だけが移調される（音名はそのまま）。
   * 例: 主音 D の曲を本調子の工工四で書くなら key: 'D', tuningShift: 2 → 合 = D3, 工 = D4
   */
  tuningShift?: number;
  /** 主音（省略時 'C'）。音階外チェックと表示に使う */
  key?: KeyName;
  scale: ScaleType;
  /**
   * ハネ（スウィング）量 0〜1。0 = イーブン、1 = 完全な3連ハネ。
   * 8分の裏拍を後ろにずらす。カチャーシーや八重山の軽快な曲は 0.2〜0.5 が目安。
   */
  swing?: number;
  /** タイミング・ベロシティの人間らしい揺れ 0〜1（省略時 0.3）。乱数は固定シードなので毎回同じ結果になる */
  humanize?: number;
  tracks: {
    sanshin?: SanshinNote[];
    taiko?: DrumHit<TaikoSound>[];
    sanba?: DrumHit<SanbaSound>[];
    bass?: PitchedNote[];
    chords?: ChordEvent[];
  };
  mix?: Partial<Record<PartName, TrackMix>>;
  /** リバーブの部屋の大きさ 0〜1（省略時 0.5） */
  reverbSize?: number;
}

/** レンダリング時の上書き設定 */
export interface RenderOverrides {
  bpm?: number;
  mix?: Partial<Record<PartName, TrackMix>>;
}
