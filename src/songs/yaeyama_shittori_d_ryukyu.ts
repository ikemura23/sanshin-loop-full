// 八重山民謡風のしっとりしたループ。夕暮れの浜辺のような穏やかさ（律音階の試作は沖縄らしさが薄く不採用）。
// 主音 D・琉球音階（D F# G A C#）。本調子を2半音上げ（tuningShift: 2）、工工四の型をそのまま D に移している。
//   合D3 老F#3 / 四G3 上A3 尺C#4 / 工D4 六F#4 七G4 八A4（中=B3・九=B4 は音階外、女11=C#5 は音域外なので使わない）
// F#→G、C#→D の半音を聴かせ、F#・C# では止めない。核音は D・G・A。
// 三板は毎小節4拍目の1打だけにし、スネア代わりに使う。
import { bars, bassFromChords, melody, progression, repeat, sanba, shift, taiko } from '../compose.ts';
import type { Song } from '../types.ts';

const sanshin = melody(`
  | 工> - 工 u:六 七 - . . | 八 - 八 k:七 六 七 - . | 工 - 工 u:六 七 - . 八 | - 七 六 七 尺 工 - . |
  | 八 - 八 k:七 . 六 u:七 - | 七 - . 七 u:八 - - . | 八 - k:七 六 . 七 六 七 | 尺 工 - - . . 合 - |
  | 工> - 工 u:六 七 - . 八 | - 八 k:七 六 . 七 u:八 - | 八 - 八 k:七 六 u:七 - . | 上 . u:尺 工 - - . . |
  | 四 - 四 u:上 工 - . 六 | - 七 七 u:八 - . 八 - | 八 - k:七 六 . 七 尺 工 | - - 合 - . . 上 - |
`);

const chords = progression(`
  | D5 | - | G5 | - | D5 | - | A5 | D5 |
  | D5 | - | G5 | - | A5 | - | G5 | A5 |
`, { velocity: 0.5 });

const beat = taiko('D . . . . . . . . . d . . . . .', { velocity: 0.7 });
const fill = taiko('D . . . k . . . d . d . K . k k', { velocity: 0.7 });
const taikoTrack = [
  ...repeat(beat, 7, bars(1)),
  ...shift(fill, bars(7)),
  ...shift(repeat(beat, 7, bars(1)), bars(8)),
  ...shift(fill, bars(15)),
];
// 毎小節の4拍目にチッ（スネア代わり）。太鼓フィルの8・16小節目は抜く（ループ全体で14打）
const snare = sanba('. . . . . . . . . . . . x . . .', { velocity: 0.4 });
const sanbaTrack = [...repeat(snare, 7, bars(1)), ...shift(repeat(snare, 7, bars(1)), bars(8))];
const bass = bassFromChords(chords, 'R - . . 5 - . .', { velocity: 0.7 });

const song: Song = {
  id: 'yaeyama_shittori_d_ryukyu',
  title: '八重山 夕凪（D琉球）',
  description: '主音 D・琉球音階・本調子の、しっとり穏やかな八重山民謡風ループ',
  style: 'yaeyama-ballad',
  bpm: 100,
  bars: 16,
  chindami: 'honchoshi',
  tuningShift: 2,
  key: 'D',
  scale: 'ryukyu',
  swing: 0.15,
  humanize: 0.35,
  tracks: { sanshin, taiko: taikoTrack, sanba: sanbaTrack, bass, chords },
  mix: {
    sanshin: { gain: 1.1, pan: 0, reverb: 0.3 },
    taiko: { gain: 0.7, pan: -0.15, reverb: 0.15 },
    sanba: { gain: 0.3, pan: 0.3, reverb: 0.2 },
    bass: { gain: 0.55 },
    chords: { gain: 0.25, reverb: 0.4 },
  },
  reverbSize: 0.65,
};
export default song;
