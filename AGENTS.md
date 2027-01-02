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
- 台本は一回きり（R8、本人 2026-12-30）。要るカードの中だけで作って使い、リポジトリに入れない。台本を書く・磨く・確認する作業や問いを作らない。例外は本人が名指しで指定した台本だけ。
- clone したら一度 `git config core.hooksPath .githooks` を実行する（R8 の検査が commit の前に動く）。
- 新しい作業は自分で始めず、`recordinator board add` でカードにしてから `board next` で振り分ける（2026-12-21 本人）。
- 担当AIと検収AIは名指ししない（本人 2026-12-25「他のカードもモデル指定はユニバーサルにしたい」）。書き方（AIの案）は `--for-agent claude,codex,antigravity,haiku --review peer`。要る端末は `--for-device`、画面・配備・clone外への保存などは `--needs` に書く。`--kind` と `--prefer` は名指しが入るので、REC-124（Recordinator）が済むまで付けない。
- 作業は `board/cards/` のカードから取る。取り方と終え方は `board/README.md`。
- かんばんのカードの範囲で作ったコード・文書は `master` へ通常 push してよい（本人 2026-12-23）。force push・公開・素材の現物の commit は含まない。

## Haiku 作業レーン

- 調査・構造の書き出し・試作・定型の検証は、`docs/haiku/` の作業カードにして Claude Haiku に回せる。設計メモは `docs/haiku/README.md`、カードの一覧は `docs/haiku/cards/INDEX.md`、Haiku が毎回読むのは `docs/haiku/RUNBOOK.md`。
- `docs/haiku/` のカードは、書く回・実行する回・検収する回を分ける。どの回もモデルは問わず、実行する回はカード1枚とその結果ファイルだけを変える。
- 取得・配置・変換・実行はAIが行う。本人に回すのはログインなど本人にしかできない一歩だけ（2026-12-20 本人）。

## 記録と増加の基準

共通の開発思想は `~/.claude/docs/ops/principles.md`（正本は Recordinator の `docs/PRINCIPLES.md`）。文書・作業場所を増やす前に読む。
Recordinator の Task への書き込みは 2026-12-19 に止めた。結果はカードの `result`・commit message・`CONTINUATION.md` に書き、本人の判断待ちだけ Recordinator の問い（`recordinator ask`、Project ID: p07ed9dd624）にする。

md を増やす commit（`board/out/` の結果など）は、本文に「Growth-Ok: 理由」を書き、同じ commit で次の行の md を現在値にする。

growth-baseline: files=491 md=201 worktrees=1
