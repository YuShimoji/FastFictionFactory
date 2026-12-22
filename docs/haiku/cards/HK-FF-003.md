# HK-FF-003 tests/ の6本を回して結果と時間を記録する

Status: hold board/cards/HK-FF-003.md へ移した
種類: 定型の検証
基準: branch `codex/video-production-map`（commit `cb118fe` 以降）
大きさ: 読むファイル6本、実行6回、20分以内の想定
作成: Claude Opus 2026-12-20

## 目的

テストが今の端末で通るか、落ちるなら環境（道具が無い・パスの違い）によるものか、中身の食い違いかを分けて記録する。上位モデルが「どのテストを信用してよいか」を判断する材料にする。

2026-12-20 に Linux のクラウド環境で試走した結果（参考）：control-plane-convergence 10/10、integration-evidence 13/13 は通過。full-raster-candidate 1件、private-pipeline 6件、raster-case-digest 1件、transition-continuity 1件が失敗（原因は未調査）。

## 読むファイル

- `tests/*.test.mjs`（失敗した試験の本体だけ）

## やること

1. 実行前に `git status --short` を保存する。
2. `tests/` の各ファイルを1本ずつ `node --test <ファイル>` で実行し、終了コード・通過数・失敗数・時間を記録する。
3. 失敗した試験ごとに、試験名と、エラーの最初の意味のある行（`Error:`・`code:`・無いファイルやコマンドの名前）を書き、原因を「環境（道具・パス）」「成果物の食い違い（ハッシュ・件数）」「不明」に分ける。分け方の根拠も書く。
4. 実行後に `git status --short` を取り、手順1と違えば差分のパスを書く（戻さない）。

## やってはいけないこと

- テストや tools を直す。
- 依存（sharp・ffmpeg など）を入れる。足りない道具は名前だけ書く。

## 書いてよい場所

- `docs/haiku/out/HK-FF-003.md`
- `docs/haiku/cards/HK-FF-003.md` の `Status:` 行

## 完了条件

- 6本すべての行がある。失敗した試験すべてに原因の分類がある。

## 確認方法

- 表の失敗数の合計と、各ファイルの `# fail` の行の合計が一致する。
