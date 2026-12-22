Project-local instructions first. Global rules are fallback only.

Do not grow this file into procedures, status, roadmap, closeout templates, or history.

Read these repo-local files before changing product behavior or review claims:

- `docs/project-context.md`
- `docs/review/current-status.md`
- `docs/workflow.md`
- `docs/qa-gates.md`
- `docs/decision-log.md`
- `docs/idea-ledger.md`
- `artifacts/primary-imagery-quarantine/primary-imagery-quarantine.json` before any primary-imagery or visual-direction claim

If a referenced file is missing, treat it as stale context, not as a blocker.

For residual work, report purpose, effect, requirements, state, owner, and next move.

## 現行の目標とかんばん

- 現行の目標は `.scratch/video-production/map.md`。食い違うときは、旧作（真鍮の蛾・CASE_DIGEST）の方針を書いた文書より地図を優先する。
- 作業は `board/cards/` のカードから取る。取り方と終え方は `board/README.md`。
- かんばんのカードの範囲で作ったコード・文書は `master` へ通常 push してよい（本人 2026-12-23）。force push・公開・素材の現物の commit は含まない。

## Haiku 作業レーン

- 調査・構造の書き出し・試作・定型の検証は、`docs/haiku/` の作業カードにして Claude Haiku に回せる。設計メモは `docs/haiku/README.md`、カードの一覧は `docs/haiku/cards/INDEX.md`、Haiku が毎回読むのは `docs/haiku/RUNBOOK.md`。
- カードを書く・検収する・状態文書へ反映するのは上位モデル。Haiku はカード1枚とその結果ファイルだけを変える。
- 取得・配置・変換・実行はAIが行う。本人に回すのはログインなど本人にしかできない一歩だけ（2026-12-20 本人）。
