# CONTINUATION — FastFictionFactory

最終確認: 2026-12-04（`docs/review/current-status.md`（845行、最終 2026-08-13）の主張を git・ブランチ・実テストと照合して移した。旧文書は `git log` で引ける）

## 目標と完成条件

AI 生成の短編ミステリー動画の制作補助。現在の段階は、CASE_DIGEST 系の private 候補を人間が判定し、既定の成果物 `fff-private-previsualization-timeline-001` から accepted successor `fff-private-raster-case-digest-001`（default-off）へ移すかを決めること。
完了条件: 統合順の決定、master への統合と push、人間判定の記録。production・rights・音声・公開は範囲外で未承認。
詳細: `docs/project-context.md`、`docs/workflow.md`、`docs/qa-gates.md`。

## 現在地

- 作業ブランチ `docs/slim-work-records-20261109`（master より 5 commit 先、`origin` と同期、clean）。`master = origin/master = 41d1a55`（2026-10-02、`0 0`）。
- 旧文書の「control-plane convergence ブランチが master に未統合」は**もう古い**。実装 `197d23d` と handoff `dab9810` は master に入っている（`merge-base --is-ancestor` で確認）。convergence 用の独立ブランチはもう無い。
- master に未統合なのは次のとおり。ローカル `codex/fff-case-digest-writer-integration-v1`（`3d5cf10`、5 commit 先、origin にも同名）と `codex/fff-remote-handoff-20260728`（ローカルのみ、6 commit 先）。さらに origin に `codex/*` が 9 本（`densou-series-intake-v1`、`case-digest-editorial-treatment`・`english-*`・`release-candidate-preparation` ほか）。ほぼ 2026-07〜08 の古い分岐。
- 既定の成果物は `fff-private-previsualization-timeline-001`。accepted successor は `fff-private-raster-case-digest-001`（範囲限定の承認、default-off、無音）。`fff-private-materialized-motion-previs-001` は却下・archive 専用。Densou の実素材は `UNBOUND` で、どの gate の根拠にも使わない。
- 検証（2026-12-04 実測）: `tests/fff-case-digest-control-plane-convergence.test.mjs` 10/10、`…integration-evidence.test.mjs` 13/13 は通る。`tests/fff-private-pipeline.test.mjs` は 0/6 で失敗する。`validate-case-digest-control-plane` は `current_path_pass=false`（accepted successor の validator と dedicated tests が 0/0）。
- 通常入口: `public/review/index.html`（`?mode=brief` が既定）、`scripts/operator/open_review.ps1`。

## 判断待ち

| ID | 問い | 選択肢 | 選ぶと変わること | 止まっている作業 | Recordinator Q |
|---|---|---|---|---|---|
| D1 | master 未統合ブランチの統合順 | A: `codex/fff-case-digest-writer-integration-v1` を先に統合 / B: 先に `docs/slim-work-records-20261109`（整理 5 commit）を master へ統合 / C: 古い `codex/*` を統合せず archive として残す | A は Writer Source Adaptation v0・Decision Workspace v1 が入るが、整理後の master と衝突し得る。B は文書整理を固めてから Writer を載せる | Writer 系の取り込み、CASE_DIGEST の次工程 | 未起票 |
| D2 | master への push の承認 | 承認する / 保留 | 承認すると D1 の結果を origin/master へ反映する。force push と履歴改変は含まない | D1 の実行 | 未起票 |
| D3 | 2026-11-09 の整理（`artifacts/` から 3 テスト・過去 package を削除）で壊れた検証鎖をどうするか | A: `fff-private-pipeline.test.mjs` と accepted successor の validator を直す / B: 削除済みの前提に合わせて manifest の validation_command を縮める / C: 保留 | A・B はどちらも成果物・検証の範囲を変える。C は `current_path_pass=false` のまま | 成果物の再検証、`validate-case-digest-control-plane` の合格 | 未起票 |
| D4 | 人間の判断（旧文書「Human-Owned Decision Packet」）: Toma の運命、真鍮の蛾の真相、評議会の動機 | 旧文書の選択肢のとおり（暫定の運命を選ぶ / 保持） | 選ぶまで ending に依存する profile・timeline・canon の採用は保留のまま | ending 依存の採用、最終 canon | 未起票 |

## 次の一手

- 本人: D1・D2 を決める。D3 は D1 の後でよい。
- Claude/Codex: D1 と D2 の承認後に統合し、`node --test tests/fff-case-digest-control-plane-*.test.mjs` と `validate-case-digest-control-plane` を再実行する。終了条件: master に統合され、`origin/master` と `0 0`。
- 本人: 旧文書の Next Recommended Slice（Beat 2 の Composition Board 後の 1 slice）を再開するかを、D1 の後に決める。

## ブロッカー

- 統合と push の承認が無い（D1・D2）。解消: 本人の決定。
- 検証鎖の一部が既に壊れている（`fff-private-pipeline.test.mjs` 0/6、`current_path_pass=false`）。原因: 2026-11-09 の `4e10673`（`artifacts/` の過去 package と専用テスト 3 本の削除）。解消: D3。
- 未確認: 旧文書の 2026-07〜08 時点の個別の成果物（Beat 2 Board、Visual Treatment Pilot ほか 30 以上）の現物の有無は、1 件ずつ照合していない。`artifacts/ARTIFACTS.md` が成果一覧の正本。

## 引き継ぎ

- 基準 commit: master `41d1a55`。この文書を含む commit が HEAD（`git log -1` で確認）。
- テスト結果: 上の「現在地」の実測のとおり（23 件通る、pipeline 6 件失敗は削除前から）。`docs/review/current-status.md` の削除前後で結果は同じ。
- 上流との一致: 作業ブランチは `origin/docs/slim-work-records-20261109` と同期。master への統合は D1・D2 待ち。
- 旧文書: `docs/review/current-status.md` は削除。ツール（`tools/fff-state.mjs` ほか）が参照する箇所は読み込みに失敗しても出力が変わらないことを確認した。
