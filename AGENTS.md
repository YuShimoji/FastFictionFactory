Project-local instructions first. Global rules are fallback only.

Do not grow this file into procedures, status, roadmap, closeout templates, or history.

Read these repo-local files before changing product behavior or review claims:

- `docs/product-brief.md`（完成想定の正本）
- `CONTINUATION.md`
- `.scratch/video-production/map.md`
- `docs/project-context.md`（先頭の「現行の目標」の節）
- 旧作を扱う時だけ: `docs/project-context.md` の残り、`docs/workflow.md`、`docs/qa-gates.md`、`docs/decision-log.md`、`docs/idea-ledger.md`
- `artifacts/primary-imagery-quarantine/primary-imagery-quarantine.json` before any primary-imagery or visual-direction claim

If a referenced file is missing, treat it as stale context, not as a blocker.

For residual work, report purpose, effect, requirements, state, owner, and next move.

## 現行の目標とかんばん

- 完成想定の正本は `docs/product-brief.md`（完成条件 C1〜C6）。地図 `.scratch/video-production/map.md` は設計の記録で、正本より下。旧作（真鍮の蛾・CASE_DIGEST）の文書より地図を優先する。
- カードには `serves:`（効く完成条件）を書く。どれにも効かないカードは作らない（R2）。
- 操作試作は一つの画面・工程につき2回まで。2回目も不合格なら製品の最小版へ切り替える（R3）。本人の操作確認は段の検収だけ（R5）。
- 作業は `board/cards/` のカードから取る。取り方と終え方は `board/README.md`。
- かんばんのカードの範囲で作ったコード・文書は `master` へ通常 push してよい（本人 2026-12-23）。force push・公開・素材の現物の commit は含まない。

## Haiku 作業レーン

- 調査・構造の書き出し・試作・定型の検証は、`docs/haiku/` の作業カードにして Claude Haiku に回せる。設計メモは `docs/haiku/README.md`、カードの一覧は `docs/haiku/cards/INDEX.md`、Haiku が毎回読むのは `docs/haiku/RUNBOOK.md`。
- カードを書く・検収する・状態文書へ反映するのは上位モデル。Haiku はカード1枚とその結果ファイルだけを変える。
- 取得・配置・変換・実行はAIが行う。本人に回すのはログインなど本人にしかできない一歩だけ（2026-12-20 本人）。

## 記録と増加の基準

共通の開発思想は `~/.claude/docs/ops/principles.md`（正本は Recordinator の `docs/PRINCIPLES.md`）。文書・作業場所を増やす前に読む。
Task・進捗・問い・提案・返却は、Recordinator の Task に書く（`~/.claude/docs/ops/principles.md` の「Task」、手順は `recordinator-forms`）。Project ID: p07ed9dd624。

md を増やす commit（`board/out/` の結果など）は、本文に「Growth-Ok: 理由」を書き、同じ commit で次の行の md を現在値にする。

growth-baseline: files=491 md=196 worktrees=1
