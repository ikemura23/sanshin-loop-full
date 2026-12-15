// 夜の海辺で聴くような、穏やかで少し切ない琉球ポップスのバラード。
// 主音 C・pops 音階（骨格は琉球音階 C E F G B）・本調子。D・A は使わない。
//   工工四: 合C3 / 上G3 尺B3 / 工C4 六E4 七F4 八G4 女11=B4 女12=C5
// 1〜8小節 = Aメロ、9〜16小節 = サビ。E→F・B→C の半音を聴かせ、E・B では止めない。
// 問い（2・6・10・14小節目）は F か G、答え（4・8・12・16小節目）は C で終える。
// サビの頂点（13小節目）で 女11 u:女12（B4→C5）を1回だけ鳴らす。男弦の合は8・16小節目の着地だけ。
import { bars, bassFromChords, melody, progression, repeat, sanba, shift, taiko } from '../compose.ts';
import type { Song } from '../types.ts';

const sanshin = melody(`
  | 工> - 工 u:六 七 - - . | . 七 u:八 - . 八 - - | 八 - k:七 六 七 - . . | . 上 u:尺 工 - - - . |
  | 工> - 工 u:六 七 - . 七 | - 八 - k:七 六 七 - . | 七 - 七 k:六 工 - . 尺 | 工 - - . . 合 - . |
  | 八> - . 八 七 u:八 - . | . 工 u:六 七 - . 八 - | 八 - k:七 六 七 - . 八 | - 七 k:六 工 - - . . |
  | 八> - . 八 女11 u:女12 - - | - . 八 - 七 u:八 - . | 七 - k:六 工 . 上 u:尺 工 | - - - . 合 - . . |
`);

const chords = progression(`
  | Fmaj7 | G | Em7 | Am7 | Fmaj7 | G | Csus4 C | G |
  | Fmaj7 | G | Em7 | Am7 | Fmaj7 | G | Csus4 C | G |
`, { velocity: 0.5 });

// 1拍目のドン、3拍目の軽いドン、2・4拍に弱いカッ。8・16小節目は控えめなフィル
const beat = taiko('D . . . k . . . d . . . k . . .', { velocity: 0.6 });
const fill = taiko('D . . . k . . . d . k . d . k k', { velocity: 0.5 });
const taikoTrack = [
  ...repeat(beat, 7, bars(1)),
  ...shift(fill, bars(7)),
  ...shift(repeat(beat, 7, bars(1)), bars(8)),
  ...shift(fill, bars(15)),
];

// 三板は2小節に1打（偶数小節の4拍目）。フィルの8・16小節目は抜く（ループ全体で6打）
const sanbaHit = sanba('. . . . . . . . . . . . x . . .', { velocity: 0.4 });
const sanbaTrack = [
  ...shift(repeat(sanbaHit, 3, bars(2)), bars(1)),
  ...shift(repeat(sanbaHit, 3, bars(2)), bars(9)),
];

const bass = bassFromChords(chords, 'R - . . 5 - . .', { velocity: 0.7 });

const song: Song = {
  id: 'ryukyu_pops_slow_c',
  title: '夜の浜辺（C琉球ポップス）',
  description: '主音 C・pops 音階・本調子の、穏やかで少し切ない琉球ポップス・バラードのループ',
  style: 'ryukyu-pops-ballad',
  bpm: 80,
  bars: 16,
  chindami: 'honchoshi',
  tuningShift: 0,
  key: 'C',
  scale: 'pops',
  swing: 0,
  humanize: 0.35,
  tracks: { sanshin, taiko: taikoTrack, sanba: sanbaTrack, bass, chords },
  mix: {
    sanshin: { gain: 1.1, pan: 0, reverb: 0.3 },
    taiko: { gain: 0.6, pan: -0.15, reverb: 0.18 },
    sanba: { gain: 0.25, pan: 0.3, reverb: 0.25 },
    bass: { gain: 0.65 },
    chords: { gain: 0.3, reverb: 0.5 },
  },
  reverbSize: 0.65,
};
export default song;
