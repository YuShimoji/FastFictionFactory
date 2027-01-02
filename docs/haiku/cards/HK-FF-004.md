# HK-FF-004 artifacts/ の容量と参照を棚卸しする

Status: hold 完成条件に効かないため止めた（決まり R2、2027-01-02）
種類: 調査
基準: branch `codex/video-production-map`（commit `cb118fe` 以降）
大きさ: 一覧と検索だけ、30分以内の想定
作成: Claude Opus 2026-12-20

## 目的

`artifacts/` は約151MBで、clone と同期の時間の大半を占める。どの成果物がどの文書・検査から参照されているかを一覧にし、上位モデルが置き場（Git LFS・リポジトリ外・そのまま）を判断する材料にする。

## 読むファイル

- `artifacts/artifact-manifest.json`
- `.gitattributes`

## やること

1. `du -sh artifacts/*` で直下のフォルダ・ファイルごとの大きさを取り、大きい順に表にする。
2. 各名前で `git grep -l <名前> -- docs .scratch tools tests AGENTS.md artifacts/artifact-manifest.json` を実行し、参照元の数と種類（文書・検査・manifest）を列にする。
3. `.gitattributes` で LFS の対象になっている拡張子を書き、各行がその対象かを列にする。
4. 参照0のものを最後にまとめる。

## やってはいけないこと

- 成果物を移す・消す・書き換える。ハッシュの不変が検査の前提。

## 書いてよい場所

- `docs/haiku/out/HK-FF-004.md`
- `docs/haiku/cards/HK-FF-004.md` の `Status:` 行

## 完了条件

- `ls artifacts` の全項目が表にある。

## 確認方法

- `ls artifacts | wc -l` と表の行数を比べる。
