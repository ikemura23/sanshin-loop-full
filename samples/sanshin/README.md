# 三線サンプル配置フォルダ

C3〜C5 の半音すべて（25音）と、追加の A2・B2・C#5・D5（4音）の単音WAVです。レンダリング時に自動で読み込まれます。
この29音はピッチシフトなしで鳴ります。サンプルが無い A#2 と、音域外（G#2 以下・D#5 以上）だけ、近いサンプルをピッチシフトして補います。
ファイルが欠けている音は近い音程のサンプルをピッチシフトし、1つも無い場合は合成プラック音で鳴ります。

ファイル名の `s` はシャープです（`Cs3` = C#3、`As3` = A#3 = B♭3）。

| ファイル名 | 音程 | MIDI |
|---|---|---|
| sanshin_chroma_01_C3.wav | C3 | 48 |
| sanshin_chroma_02_Cs3.wav | C#3 / D♭3 | 49 |
| sanshin_chroma_03_D3.wav | D3 | 50 |
| sanshin_chroma_04_Ds3.wav | D#3 / E♭3 | 51 |
| sanshin_chroma_05_E3.wav | E3 | 52 |
| sanshin_chroma_06_F3.wav | F3 | 53 |
| sanshin_chroma_07_Fs3.wav | F#3 / G♭3 | 54 |
| sanshin_chroma_08_G3.wav | G3 | 55 |
| sanshin_chroma_09_Gs3.wav | G#3 / A♭3 | 56 |
| sanshin_chroma_10_A3.wav | A3 | 57 |
| sanshin_chroma_11_As3.wav | A#3 / B♭3 | 58 |
| sanshin_chroma_12_B3.wav | B3 | 59 |
| sanshin_chroma_13_C4.wav | C4 | 60 |
| sanshin_chroma_14_Cs4.wav | C#4 / D♭4 | 61 |
| sanshin_chroma_15_D4.wav | D4 | 62 |
| sanshin_chroma_16_Ds4.wav | D#4 / E♭4 | 63 |
| sanshin_chroma_17_E4.wav | E4 | 64 |
| sanshin_chroma_18_F4.wav | F4 | 65 |
| sanshin_chroma_19_Fs4.wav | F#4 / G♭4 | 66 |
| sanshin_chroma_20_G4.wav | G4 | 67 |
| sanshin_chroma_21_Gs4.wav | G#4 / A♭4 | 68 |
| sanshin_chroma_22_A4.wav | A4 | 69 |
| sanshin_chroma_23_As4.wav | A#4 / B♭4 | 70 |
| sanshin_chroma_24_B4.wav | B4 | 71 |
| sanshin_chroma_25_C5.wav | C5 | 72 |
| sanshin_chroma_26_A2.wav | A2 | 45 |
| sanshin_chroma_27_B2.wav | B2 | 47 |
| sanshin_chroma_28_Cs5.wav | C#5 / D♭5 | 73 |
| sanshin_chroma_29_D5.wav | D5 | 74 |

確認コマンド: `npm run samples`
