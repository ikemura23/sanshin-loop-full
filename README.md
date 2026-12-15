# sanshin-loop-full

三線が主役のシームレスループBGMを、TypeScript で書いた「楽曲の設計図」から WAV に合成するローカル環境です。
三線サンプルは C3〜C5 の半音すべて（25音）に A2・B2・C#5・D5 を加えた29音で、琉球音階・律音階から都節・ヨナ抜き・長調・短調まで、主音も自由に選べます。

旧版 [sanshin-loop](https://github.com/ikemura23/sanshin-loop)（三線12音版、タグ `v1-12notes`）の後継プロジェクトです。

## 使い方

Node.js 20 以上が必要です。

```bash
npm install
```

```bash
npm run samples
```

```bash
npm run render -- <曲ID>
```

```bash
npm run dev
```

- `npm run samples` … 三線サンプル29音の配置状況、工工四の早見表、音階の一覧を表示
- `npm run render -- <曲ID>` … `output/<曲ID>.wav`（全体）と `output/<曲ID>/<パート>.wav`（パート別）を書き出す
- `npm run dev` … 試聴UI（http://localhost:5173）。ループ再生、ミュート/ソロ、音量、BPM、継ぎ目の確認

## 曲を作る

曲は `src/songs/<id>.ts` に1ファイル1曲で書きます。書き方・音楽理論・スタイル別のレシピは [AGENTS.md](AGENTS.md)、
三線メロディの作り方は [docs/melody-rinken-style.md](docs/melody-rinken-style.md) にまとめています。
AI エージェント（Claude Code など）に「〇〇風の曲を作って」と頼むと、AGENTS.md の手順で設計図を書いてレンダリングまで行います。

## 構成

| 場所 | 内容 |
|---|---|
| `samples/sanshin/` | 三線の単音WAV（C3〜C5 の25音＋A2・B2・C#5・D5） |
| `src/songs/` | 楽曲の設計図 |
| `src/sanshinMap.ts` | 音名・工工四・勘所 → サンプルの解決、調弦・調・音階の定義 |
| `src/renderer.ts` | レンダリングとシームレスループ処理 |
| `src/ui/` | 試聴UI |
| `output/` | 生成物（git 管理外） |
