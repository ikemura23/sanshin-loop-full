// 25音サンプルの動作確認用。主音 A・長調（骨格は琉球音階 A C# D E G#）のエイサーポップ風ループ。
// 本調子を3半音下げ（tuningShift: -3）、工工四の型をそのまま A に移している。
//   四D3 上E3 中F#3 尺G#3 / 工A3 六C#4 七D4 八E4 九F#4 女11=G#4 女12=A4
// 旧12音版では出せなかった C#・F#・G# と G#4・A4 を使う。
import { bars, bassFromChords, melody, progression, repeat, sanba, shift, taiko } from '../compose.ts';
import type { Song } from '../types.ts';

const sanshin = melody(`
  | 工> 工 u:六 七 . 七 k:六 工 | . 工 六 七 - . 八 - | 工 工 u:六 七 . 七 k:六 工 | 上 . u:尺 工 - - . . |
  | 八 八 九 八 . 七 u:八 - | 八 . 女11 u:女12 - 女12 九 八 | 七 七 u:八 七 . 六 u:七 六 | 尺 工 - . 上 u:尺 工 - |
  | 四> . 四 u:上 尺 工 . 上 | 四 . 中 上 - . 四 - | 工 工 u:六 七 . 七 k:六 工 | 八 . 八 九 女11 u:女12 - . |
  | 女12 女12 k:女11 九 . 八 七 . | 六 u:七 八 - . 七 六 七 | 八 八 七 六 . 尺 工 - | 工 - . . 上 . u:尺 . |
`);

const chords = progression(`
  | A | A D | A | E A | A | A E | D E | A |
  | D | D | A | E | F#m | D | E | A E |
`);

const beat = taiko('D . . . k . . . . . d . k . . .');
const fill = taiko('D . d . k . d d K . d d K k K k');
const taikoTrack = [
  ...repeat(beat, 7, bars(1)),
  ...shift(fill, bars(7)),
  ...shift(repeat(beat, 7, bars(1)), bars(8)),
  ...shift(fill, bars(15)),
];
const sanbaTrack = repeat(sanba('c . x . c . x c C . x . c . x c', { velocity: 0.55 }), 16, bars(1));
const bass = bassFromChords(chords, 'R> - . R 5 . 8 .', { velocity: 0.75 });

const song: Song = {
  id: 'a_major_eisa_test',
  title: '動作確認 A長調エイサー',
  description: '25音サンプルの確認用。主音 A・長調、C#・F#・G# と高音 G#4・A4 を使うエイサーポップ風ループ',
  style: 'eisa-pop',
  bpm: 132,
  bars: 16,
  chindami: 'honchoshi',
  tuningShift: -3,
  key: 'A',
  scale: 'major',
  swing: 0.3,
  humanize: 0.35,
  tracks: { sanshin, taiko: taikoTrack, sanba: sanbaTrack, bass, chords },
  mix: {
    sanshin: { gain: 1.15, pan: 0.05, reverb: 0.2 },
    taiko: { gain: 0.85, pan: -0.15, reverb: 0.12 },
    sanba: { gain: 0.45, pan: 0.35 },
    bass: { gain: 0.65 },
    chords: { gain: 0.3, reverb: 0.35 },
  },
  reverbSize: 0.45,
};
export default song;
