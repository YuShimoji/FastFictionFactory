# HK-FF-002 tools/ の18本を棚卸しする

Status: hold board/cards/HK-FF-002.md へ移した
種類: 調査
基準: branch `codex/video-production-map`（commit `cb118fe` 以降）
大きさ: 18本の先頭を読む、30分以内の想定
作成: Claude Opus 2026-12-20

## 目的

`tools/` の各スクリプトが何をし、画像生成・ネットワーク・ffmpeg などの外部の道具を使うかを一覧にし、使ってよいもの・試作に流用できるものを上位モデルがすぐ選べるようにする。

## 読むファイル

- `tools/*.mjs` の先頭100行と、`import` と `process.argv` の行

## やること

1. 1本につき1行の表を作る：名前、行数（`wc -l`）、何をするか、主な引数、入力、出力、外部の道具（`git grep -nE "fetch\(|https?://|ffmpeg|ffprobe|sharp|playwright|openai|child_process" <ファイル>` で見つかったもの）。
2. 各名前で `git grep -l <名前> -- docs .scratch tests AGENTS.md` を実行し、参照の数を列にする。参照0のものを最後にまとめる。
3. 新しい制作ツールの試作（判断地図の「構成＋任意の型＋局所調整」）に部品として使えそうな関数があれば、ファイルと関数名だけを「次のカード案」に書く。

## やってはいけないこと

- スクリプトを実行する（読むだけ）。

## 書いてよい場所

- `docs/haiku/out/HK-FF-002.md`
- `docs/haiku/cards/HK-FF-002.md` の `Status:` 行

## 完了条件

- `ls tools` の全ファイルが表にある。

## 確認方法

- `ls tools | wc -l` と表の行数を比べる。
