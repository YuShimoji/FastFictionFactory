# CONTINUATION — FastFictionFactory

最終確認: 2027-01-02（実物・カードと照合し、工程とかんばんを組み直した）

## 目標と完成条件

正本は [docs/product-brief.md](docs/product-brief.md)（2026-12-23、本人選択）。目的は、物語の種（自作メモ・原典・NarrativeGen の物語）から公開できる品質の物語動画を少ない手作業で繰り返し作れるローカルの制作ツール。
生成モデルも生成済みの素材も必須にしない。足りない素材は不足として示す。例外は『双子の星』の語りの合成音声（本人 2026-12-23）。投稿・課金・素材の購入は範囲外。
[判断地図](.scratch/video-production/map.md) は設計の記録、[用語](GLOSSARY.md)。進め方の決まり R1〜R8 は正本にある（試作は2回まで、カードに `serves:`、台本は一回きり など）。

## 完成条件の進み（R6）

| 完成条件 | 求める物との差（2027-01-02） | カード |
|---|---|---|
| C1 構成（メモ・原典・NarrativeGen の物語から場面・人物・出来事の構成案） | 原典の範囲を人が一つずつ選ぶ所まで。構成案と採否の画面、NarrativeGen からの受け口が無い | FF-039 |
| C2 一本を書き出す | 『双子の星』一の試写版（11分08秒、語りと字幕112件）を通常の画面だけで作り、再開後も開けた。本人の試写と、「倒れる・迎え」の画が残る | FF-018 |
| C3 直して再試写 | 使用箇所だけの差し替えと、旧版からの別案は動く。再生を止めずに印と感想を残せる（FF-019）。戻り先の案内・変更の影響表示・二版の比較が無い | FF-019〜023 |
| C4 別題材 | 『手袋を買いに』の素材候補9点（`board/out/FF-024.md`、採否は未定）。全編を語る人声が無い。実績も無い | FF-024〜026 |
| C5 シリーズ（第2話） | 引き継ぎが無い | FF-040 |
| C6 出口（公開用の書き出し条件） | クレジット文・出所表・欠けの確認は「公開の準備」画面で動く。試写版は素材の出所が未記入で「公開用は未完」。公開用の実物はまだ無い | FF-038 |

## 現在地

設計・操作試作・製品の部品（FF-001〜017）は終わり、今は実作品で一周させる段。カードごとの状態は `board/cards/` が正本で、ここへは写さない。取り方は [board/README.md](board/README.md)。

- 『双子の星』B1 の画・音の採否は `board/out/FF-008.md`、「倒れる・迎え」の画の候補は `board/out/FF-036.md`（未採用）、語りの声は `board/out/FF-034.md`（仮に VOICEVOX ずんだもん）。
- 保存 `tools/fff-project.mjs`、持込 `tools/fff-assets.mjs`、時間配分 `tools/fff-timing.mjs`、書き出し `tools/fff-export.mjs`、公開の準備 `tools/fff-publish.mjs`、試写 `tools/fff-screening.mjs`、印と感想 `tools/fff-marks.mjs`、画面 `tools/fff-studio.mjs`。

製品はルートで `node tools/fff-studio.mjs` を実行し、表示されたローカル URL を開く。保存先は `projects/`。編集画面の「試写に使う素材と不足」で使用箇所ごとの利用条件を確認し「試写用に書き出す」。成功した動画は `projects/_exports/` に残り、「全編の試写」で切り替えられる。再生中に M キーで印が付き、感想と範囲は後で足す。Edge と Playwright を使う再開試験は `node tests/fff-studio.e2e.mjs`（Playwright の親ディレクトリを NODE_PATH に指定）。
操作試作 `prototypes/walkthrough/index.html` は控え（FF-031〜033）。旧作の画面は `public/review/index.html`。

## 判断待ち

| 判断 | 選択肢 | 選ぶと変わること | 止まっている作業 |
|---|---|---|---|
| 「倒れる・迎え」（8:20〜9:50、今は黒い画面）の画 | D1 / D2 / D3 / D4（`board/out/FF-036.md`）/ どれも使わない | この場面の画 | FF-018 |
| 試写版の全編を見た感想（自由に） | — | 最初に直す一箇所（FF-023） | FF-018、FF-025 |

試写版は製品を起動し、作品「双子の星 一（試写）」の「全編の試写」で開く（動画 `b573feb2`、固定版 `r1-690c3c`）。作り方は `D:/AI-Runs/FastFictionFactory/oneoff/FF-018/`。

次の2件は旧作の判断で、旧作を再開するまで保留（本人が旧作の検査を直さないと決めた 2026-12-23）。

- 旧 D3: 整理で壊れた旧作の検査をどう扱うか。
- 旧 D4: Toma の運命、真鍮の蛾の真相、評議会の動機。

旧 D1（統合順）と旧 D2（master への push）は 2026-12-23 に本人が回答済み。整理の枝だけを統合し、かんばんの範囲は master へ通常 push する。

## 次の一手

残りの工程。区切りごとに本人が見るのは実物の動画だけにし、間の合否は試験で決める（R5）。

| 区切り | できる物 | 直列の作業 | 並行できる作業 |
|---|---|---|---|
| 1 最初の一本（本人の試写待ち） | 通常の画面で作った約10分の試写版 | FF-018 | FF-024（素材集め） |
| 2 直して見比べる | 指摘一つを直した二版 | FF-019 → FF-020・021 → FF-022 → FF-023 | FF-039（構成案） |
| 3 別題材と公開の直前 | 『手袋を買いに』の一本とクレジット一式 | FF-025 → FF-026 | FF-040（続編） |

- 同時に動かすのは、触るファイルが分かれる2〜3本まで。`tools/fff-studio.mjs` を大きく変えるカード（FF-019・021・037・039）は1本ずつ。
- 調べもの・素材集めは軽いモデル、画面と保存形式は上位のモデルを使う。
- 一つのカードが2回続けて同じ所で止まったら、そのカードを置いて、次の区切りを縮める別の作業へ移る。
- 見回りの定期実行は 2026-12-26 に本人が止めた。カードは、会話を開いた担当が取った時だけ進む。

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
