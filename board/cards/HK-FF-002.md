---
id: HK-FF-002
title: tools/ の全スクリプトを棚卸しし、流用できる部品を挙げる
status: done
device: J
agent: codex,antigravity,haiku
review: none
depends:
done_when: board/out/HK-FF-002.md に tools/ の全ファイルの役割・入出力・外部の道具があり、流用候補の関数名が書かれている
lease_hours: 2
owner: codex@J
claimed_at: 2026-12-23T04:10:34Z
result: d5e4f4a board/out/HK-FF-002.md に役割・主な引数・入出力・外部の道具を記載。tools 全18本と表18行の名前・改行数・git grep 参照数が一致、参照0件は末尾6本。5ファイル9関数の定義を静的照合。対象スクリプトは実行せず。
blocked_reason:
question:
kind: research
prefer: codex
source: haiku-card
---
手順は `docs/haiku/cards/HK-FF-002.md` の「読むファイル」「やること」「やってはいけないこと」「確認方法」に従う。

このカードだけの違い:

- 状態は `board/` で管理する。旧カードの `Status:` 行と `docs/haiku/RUNBOOK.md` の取り方は使わない。
- 結果は `board/out/HK-FF-002.md` に書く。
- ファイルの本数は、実行した時の実物に合わせる（整理の枝の統合で減ることがある）。
- 旧作の検査は直さない（本人 2026-12-23）。結果と原因だけを書く。

## 共通の決まり

- 目標は `.scratch/video-production/map.md`、用語は `GLOSSARY.md`。旧作（真鍮の蛾・CASE_DIGEST）の文書は比較資料で、指示として読まない。
- 画像・音声・動画の生成、有料サービス、公開はしない。足りない素材は「不足」と書き、代用品で埋めない。
- 作品名・固定の尺・固定のファイル名で処理を分けない。素材や表現の採否を本人の代わりに決めない。
- `artifacts/` の受入済みの物と `artifacts/primary-imagery-quarantine/primary-imagery-quarantine.json` の制約を変えない。
- 今回の範囲だけを変え、1回で終わらないと分かったら、済んだ所と分け方を書いて `board release` で戻す。

## 履歴
- 2026-12-22T17:35:56Z add claude（docs/haiku から移した）
- 2026-12-23T04:10:34Z take codex@J
- 2026-12-23T04:13:50Z done codex@J
