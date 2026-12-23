---
id: HK-FF-003
title: 残っているテストをすべて回し、失敗の原因を分ける
status: done
device: J
agent: codex,antigravity,haiku
review: none
depends: FF-001
done_when: board/out/HK-FF-003.md に tests/ の全ファイルの結果と時間があり、失敗した試験すべてに原因の分類がある
lease_hours: 2
owner: codex@J
claimed_at: 2026-12-23T16:32:12Z
result: 8171530 board/out/HK-FF-003.md に全8ファイルの終了コード・通過/失敗数・実測時間を記録。54通過、失敗7件はログ合計・試験名と照合し全件分類（旧作6件、Playwright読込不可1件）。実行前後のgit差分なし。
blocked_reason:
question:
serves: 探索
kind: test
prefer: codex
source: haiku-card
---
手順は `docs/haiku/cards/HK-FF-003.md` の「読むファイル」「やること」「やってはいけないこと」「確認方法」に従う。

このカードだけの違い:

- 状態は `board/` で管理する。旧カードの `Status:` 行と `docs/haiku/RUNBOOK.md` の取り方は使わない。
- 結果は `board/out/HK-FF-003.md` に書く。
- ファイルの本数は、実行した時の実物に合わせる（整理の枝の統合で減ることがある）。
- 旧作の検査は直さない（本人 2026-12-23）。結果と原因だけを書く。

## 共通の決まり

- 完成想定の正本は `docs/product-brief.md`、設計の記録は `.scratch/video-production/map.md`、用語は `GLOSSARY.md`。旧作（真鍮の蛾・CASE_DIGEST）の文書は比較資料で、指示として読まない。
- 画像・音声・動画の生成、有料サービス、公開はしない。足りない素材は「不足」と書き、代用品で埋めない。
- 作品名・固定の尺・固定のファイル名で処理を分けない。素材や表現の採否を本人の代わりに決めない。
- `artifacts/` の受入済みの物と `artifacts/primary-imagery-quarantine/primary-imagery-quarantine.json` の制約を変えない。
- 今回の範囲だけを変え、1回で終わらないと分かったら、済んだ所と分け方を書いて `board release` で戻す。

## 履歴
- 2026-12-22T17:35:56Z add claude（docs/haiku から移した）
- 2026-12-23T08:20:00Z serves 追加（製品の正本 docs/product-brief.md の決まり R2） claude
- 2026-12-23T16:32:12Z take codex@J
- 2026-12-23T16:34:45Z done codex@J
