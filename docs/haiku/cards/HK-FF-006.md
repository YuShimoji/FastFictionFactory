# HK-FF-006 AGENTS.md が読ませる文書と判断地図の参照切れを洗い出す

Status: open
種類: 調査
基準: branch `codex/video-production-map`（commit `cb118fe` 以降）
大きさ: 読むファイル8本、20分以内の想定
作成: Claude Opus 2026-12-20

## 目的

`AGENTS.md` は再開時に7本の文書を読ませる。その文書と判断地図が、無いファイルや古い名前を指していると、再開のたびに時間を使う。参照切れを一覧にし、上位モデルが直す。

## 読むファイル

- `AGENTS.md` と、そこに並んでいる文書
- `.scratch/video-production/map.md`

## やること

1. 各文書から、相対パスのリンクとバッククォートで囲まれたパス（`docs/`・`artifacts/`・`tools/`・`tests/`・`.scratch/` で始まるもの）を拾う。
2. それぞれが今の checkout に在るかを `test -e` で確かめる（`#` 以降は外す）。
3. 無いものを1行ずつ表にする：参照している文書と行番号、参照先、近い名前の候補（`git ls-files | grep` で探す）。

## やってはいけないこと

- 文書を直す。

## 書いてよい場所

- `docs/haiku/out/HK-FF-006.md`
- `docs/haiku/cards/HK-FF-006.md` の `Status:` 行

## 完了条件

- 各文書について、拾った参照の数と無かった数が書かれている。

## 確認方法

- 表の各行の参照先で `test -e` をもう一度実行し、すべて「無い」ことを確かめる。
