# HK-FF-001 fff-state.mjs のサブコマンド地図を書き出す

Status: open（2026-12-24 01:37 JST release antigravity@J 環境要因 カード欠落 HK-FF-001.md）
種類: 構造の書き出し
基準: branch `codex/video-production-map`（commit `cb118fe` 以降）
大きさ: 1本（約4万行の tools/ のうち fff-state.mjs の分岐部分）、30分以内の想定
作成: Claude Opus 2026-12-20

## 目的

`tools/fff-state.mjs` には `validate-…`・`build-…`・`status-line` など70個ほどのサブコマンドがある。どれが今の作業の入口で、どれが過去の候補の検査かが分からず、再開のたびに探している。地図にして、上位モデルが正しい1本を選べるようにする。

## 読むファイル

- `tools/fff-state.mjs`（サブコマンドの分岐と、各サブコマンドが呼ぶ関数の先頭）
- `CONTINUATION.md` と `docs/project-context.md`（今の入口として書かれているコマンド）
- `artifacts/artifact-manifest.json` の `validation_command`

## やること

1. `git grep -noE "['\"](validate|build|verify|status|resume|check)-[a-z0-9-]+['\"]" tools/fff-state.mjs` などでサブコマンド名をすべて拾う。
2. サブコマンドごとに1行の表を作る：名前、何を確かめる・作るか（呼ぶ関数と先頭のコメントから）、読む入力ファイル、ファイルを書くか（書くなら何を）。
3. 各名前で `git grep -l <名前> -- docs .scratch AGENTS.md artifacts/artifact-manifest.json` を実行し、参照している文書を列にする。`project-context.md` か `artifact-manifest.json` にあるものを「今の入口」、それ以外を「過去」と分ける。
4. 「今の入口」だけを、実行例つきで先頭にまとめる。

## やってはいけないこと

- サブコマンドを実行する（読むだけ）。

## 書いてよい場所

- `docs/haiku/out/HK-FF-001.md`
- `docs/haiku/cards/HK-FF-001.md` の `Status:` 行

## 完了条件

- 手順1で拾った名前（重複を除く）がすべて表にある。
- 「今の入口」と「過去」の振り分けに、参照元が書かれている。

## 確認方法

- 手順1の出力から重複を除いた名前の数と、表の行数を比べる（2026-12-20 時点で70前後）。
