# CLAUDE.md

このプロジェクトのルール・音楽理論・コマンドはすべて AGENTS.md にまとめています（他の AI エージェントと共通）。
作曲・修正の依頼を受けたら、まず AGENTS.md の手順に従ってください。

@AGENTS.md

## Claude Code 向けの補足
- 曲の追加・修正は `src/songs/<id>.ts` を編集し、`npm run render -- <id>` で確認してから報告する
- 試聴UIを開くときは `.claude/launch.json` の `sanshin-loop` 設定（`npm run dev`, port 5173）を使う
- 設計図を変えたらレンダリング結果（ループ長・⚠警告・出力パス）を短く伝え、
  ユーザーには「`npm run dev` の画面で聴いてください」と案内する
- このマシンでは `cp` / `rm` が対話モード（-i）のエイリアスになっている。上書き・削除は `/bin/cp -f` `/bin/rm -f` を使う
