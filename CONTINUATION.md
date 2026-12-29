# CONTINUATION — FastFictionFactory

最終確認: 2026-12-23（git・実テスト・かんばんと照合）。2026-12-30 に台本の扱い（R8）・語りの声・判断待ちだけを更新

## 目標と完成条件

正本は [docs/product-brief.md](docs/product-brief.md)（2026-12-23、本人選択）。目的は、物語の種（自作メモか原典）から公開できる品質の物語動画を少ない手作業で繰り返し作れるローカルの制作ツール。
生成モデルも生成済みの素材も必須にしない。足りない素材は不足として示す。例外は『双子の星』の語りの合成音声（本人 2026-12-23）。投稿・課金・素材の購入は範囲外。
[判断地図](.scratch/video-production/map.md) は設計の記録、[用語](GLOSSARY.md)。進め方の決まり R1〜R8 は正本にある（試作は2回まで、カードに `serves:`、台本は一回きり など）。

## 完成条件の進み（R6）

| 完成条件 | 2026-12-23 | カード |
|---|---|---|
| C1 構成（メモ・原典から場面・人物・出来事の構成案） | 未着手。カード未作成 | FF-027 で起こす |
| C2 一本を書き出す | 作品・作業案・固定版・出力配置と、持込素材の内容別の版・用途別の採否を JSON で保存。実尺と合図から配置を計算し、固定時刻の超過を検出。FFmpeg で画・音・外部 WebVTT を一時検証のうえで任意尺書き出し（試写/完成を分離）。通常画面で試写用の固定版を書き出し、動画ごとに見た範囲と途中位置を復元。票10の回答後に方式を照合 | FF-007、FF-010〜018、FF-030〜036 |
| C3 直して再試写 | 未着手 | FF-019〜023 |
| C4 別題材 | 未着手 | FF-024〜026 |
| C5 シリーズ（第2話） | 未着手。カード未作成 | FF-027 で起こす |
| C6 出口（公開用の書き出し条件） | 未着手。カード未作成 | FF-027 で起こす |

## 現在地

| 段 | カード | 2026-12-23 の状態 |
|---|---|---|
| 設計を終える | FF-002〜007、FF-028 | 操作試作は本人の操作で不合格（何をする画面か分からない）。ラフは案1「動画が主役」に決まり、二段に分けて作り直す（FF-030〜033）。その後に開発順の選択（FF-007） |
| 一本を書き出して再開できる | FF-008〜018 | 『双子の星』B1 の画・音は採否が決まった（`board/out/FF-008.md`）。台本案は正本から外し、FF-018 の中で一回きりの物を使う（R8）。語りの声は仮に VOICEVOX ずんだもん（控えはナースロボ＿タイプＴ、`board/out/FF-034.md`）で、FF-034 は検収待ち、「倒れる・迎え」の画の候補は FF-036。保存は `tools/fff-project.mjs`、持込・再接続は `tools/fff-assets.mjs`、時間配分は `tools/fff-timing.mjs`、書き出しは `tools/fff-export.mjs`（FF-013）。作品の再開・場面編集・自動保存・復旧から試写まで接続（FF-014〜017）。次は FF-034 の検収後に実作品で本人試写（FF-018） |
| 試写から一箇所直す | FF-019〜023 | 未着手 |
| 別題材で再現する | FF-024〜027 | 未着手 |

カードごとの最新の状態は `board/cards/` が正本で、ここへは写さない。取り方は [board/README.md](board/README.md)。
製品はルートで `node tools/fff-studio.mjs` を実行し、表示されたローカル URL を開く。保存先は `projects/`。編集画面の「試写に使う素材と不足」で使用箇所ごとの利用条件を確認し「試写用に書き出す」。成功した動画は `projects/_exports/` に残り、「全編の試写」で切り替えられる。Edge と Playwright を使う再開試験は `node tests/fff-studio.e2e.mjs`（Playwright の親ディレクトリを NODE_PATH に指定）。
操作試作の入口は `prototypes/walkthrough/index.html`。旧作の画面は `public/review/index.html`。

## 判断待ち

| 判断 | 選択肢 | 選ぶと変わること | 止まっている作業 |
|---|---|---|---|
| 作り直した操作試作の前半を触った結果（FF-031） | 合格 / 不合格 / 作り直し | 試作を続けるか、製品の最小版へ切り替えるか（R3） | FF-032、FF-033、FF-007 |

次の2件は旧作の判断で、旧作を再開するまで保留（本人が旧作の検査を直さないと決めた 2026-12-23）。

- 旧 D3: 整理で壊れた旧作の検査をどう扱うか。
- 旧 D4: Toma の運命、真鍮の蛾の真相、評議会の動機。

旧 D1（統合順）と旧 D2（master への push）は 2026-12-23 に本人が回答済み。整理の枝だけを統合し、かんばんの範囲は master へ通常 push する。

## 次の一手

- 検収: FF-034 の声の一覧と既定の声（2026-12-30 本人の指定）を確かめて閉じる。閉じると FF-018 が取れる。
- 本人: 作り直した試作の前半を触る（FF-031）。
- Codex: 毎時の巡回が、依存の解けたカードを番号順に1枚ずつ進める。

## 検証

`node --test tests/<ファイル>` を1本ずつ実行した結果（2026-12-23、整理の枝の統合前と後）。

| テスト | 統合前（通過/失敗） | 統合後 |
|---|---|---|
| fff-case-digest-control-plane-convergence | 10/0 | 10/0 |
| fff-case-digest-control-plane-integration-evidence | 13/0 | 13/0 |
| fff-private-pipeline | 0/6 | 0/6（失敗の項目も同じ） |
| fff-private-full-raster-candidate | 3/1 | 整理で削除 |
| fff-private-raster-case-digest | 13/1 | 整理で削除 |
| fff-transition-continuity-narrative-clarity | 5/1 | 整理で削除 |

いずれも旧作の検査で、新しい目標の実績には数えない。`artifacts/artifact-manifest.json` には、整理で消した旧成果物への参照が残る。消した物は `git show 41d1a55:<パス>` で読める。

## 統合していない枝

旧作の枝は統合も削除もしない（本人 2026-12-23）。すべて origin にある。

| 旧作の枝 | 先頭 | 最終 commit |
|---|---|---|
| `codex/cloud-development-20261011` | `48c53a5` | 2026-10-11 |
| `codex/densou-series-intake-v1` | `9a6c397` | 2026-08-13 |
| `codex/fastfiction-handoff-20260803` | `a196a01` | 2026-08-31 |
| `codex/fff-case-digest-editorial-treatment-v1` | `fd6c8e0` | 2026-07-28 |
| `codex/fff-case-digest-english-documentary-successor-v1-thank-r2` | `1dea774` | 2026-08-05 |
| `codex/fff-case-digest-english-verbatim-bilingual-v1` | `2a2cb5d` | 2026-07-29 |
| `codex/fff-case-digest-format-reset-continuity-v1` | `2e96bd3` | 2026-07-26 |
| `codex/fff-case-digest-release-candidate-preparation-v1` | `e1eddbb` | 2026-07-31 |
| `codex/fff-case-digest-writer-integration-v1` | `3d5cf10` | 2026-07-28 |
| `codex/sharp-package-resolution` | `33f2b01` | 2026-12-13 |
| `codex/workflow-control-plane-reset` | `5e5f627` | 2026-07-10 |

地図の調査の枝も未統合で残る: `research/leisure-market`（`1b50128`）、`research/listening-comparison`（`6b11deb`）、`research/viewer-evidence`（`3f8df27`）。
