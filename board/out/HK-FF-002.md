# HK-FF-002　制作ツールの棚卸し

2026-12-23、master の `714c9eb` で [tools](../../tools/) 直下の18本を静的に調査した。各ファイルの先頭100行、import、process.argv、関連する処理を確認した。スクリプトは実行していない。入出力は各コマンドの主なものをまとめた。

- 行数は改行数（`wc -l` 相当）。参照はファイル名ごとに `git grep -l <名前> -- docs .scratch tests AGENTS.md` で一致したファイル数。末尾6本の0件はこの範囲に限る。例えば絵コンテの関数は tools 内の fff-state.mjs が呼び出す。
- 引数欄の「検査」は `validate-対象名` と `smoke-対象名`。対象名はファイル名から `fff-` と `.mjs` を除いた部分。「固定結果」は指定する場合に既定の結果JSONのパスだけを受け付ける。
- 外部欄は `git grep -nE 'fetch\(|https?://|ffmpeg|ffprobe|sharp|playwright|openai|child_process'` の一致箇所と呼び出し先を確認した。全件 Node.js。子プロセスは child_process 経由。HTTP の SVG 名前空間、HTTPS の出典・検査例は通信処理を示さない。指定パターンで fetch 呼び出しと openai の一致は0件。

| ファイル | 行数 | 役割 | 主な引数 | 入力 | 出力 | 外部の道具・URLの用途 | 参照 |
|---|---:|---|---|---|---|---|---:|
| fff-asset-rights-readiness-packet.mjs | 1149 | ショットごとに素材の要件と権利確認状況を整理 | build、capture、smoke、validate [結果] | 統合構図、参照元とその記録 | 権利確認用JSON・HTML、一覧、画面、検査結果 | Playwright（Edge） | 4 |
| fff-composition-expansion-wave1.mjs | 708 | 第1・3幕の6ショットの構図と参照元を照合 | capture-browser、検査 [固定結果] | 構図JSON・HTML、CSV、絵コンテ、参照画像 | 画面、マニフェスト、結果JSON | Playwright、HTTPSは異常例 | 1 |
| fff-extract-local.mjs | 996 | メモから要素と根拠を抽出して検証 | [メモ 出力 結果]、--matrix [入力先 出力先 結果] | メモまたは試験データ一式 | 抽出JSON、単体または一括の検査結果 | 子プロセスでNode.js | 12 |
| fff-primary-imagery-raster-pilot.mjs | 877 | 指定3カットのPNGを取り込み、来歴と制約を検査 | ingest --shot-b04-01、--shot-b05-02、--shot-b02-03 に各PNG、build、validate | PNG、隔離規則、ショット定義 | 画像、来歴CSV、比較一覧、HTML・JSON | sharp、Playwright、HTTPはSVG | 1 |
| fff-private-full-raster-candidate.mjs | 1405 | 全ショットの静止画から動きと字幕を含む試写版を組む | build、validate [結果]、smoke | 元画像、試写タイムライン、制作指示、隔離規則 | 派生画像、ショット対応CSV、MP4、HTML、結果JSON | sharp、Playwright、子プロセスでffmpeg・ffprobe、HTTPはSVG | 1 |
| fff-private-pipeline.mjs | 1756 | 試写動画の工程を記録し、中断位置から再開・検証 | dry-run、build、status、resume、verify、--run-dir、--source-root、--stop-after | 元フレーム、タイムライン、既存の工程記録 | 外部実行先のMP4、工程別・全体の記録、状態表示 | 子プロセスでffmpeg・ffprobe | 11 |
| fff-private-previsualization-timeline.mjs | 695 | 構図と素材要件を時間軸に並べて試写用に書き出す | build、smoke、validate [結果] | 統合構図、権利確認資料、ローカル素材 | フレーム、タイムラインJSON、再生HTML、MP4 | Playwright（Edge）、子プロセスでffmpeg・ffprobe | 3 |
| fff-private-raster-case-digest.mjs | 2330 | 明瞭化版を事件要約形式に再構成し字幕と映像を照合 | build、rebuild-metadata、smoke、validate [結果] | 明瞭化版のモデル・画像、台本定義 | 台本Markdown、字幕付きMP4、再生HTML、対応CSV・結果JSON | sharp、Playwright、子プロセスでffmpeg・ffprobe、HTTPはSVG | 6 |
| fff-source-span-review-pack.mjs | 387 | 抽出要素の原文範囲と振り分けを突き合わせ、要確認箇所を列挙 | [原文ディレクトリ 抽出先 一括結果 出力] | 試験原文、抽出JSON、一括検査結果 | 根拠・注意点をまとめたレビュー用JSON | 子プロセスでNode.js | 13 |
| fff-state.mjs | 24750 | 企画状態・抽出・制作成果の検証と各工程の呼び出し | validate、validate-extraction、smoke-routing-policy など [入力 出力] | 状態JSON、原文、成果物台帳、検査データ | 検証表示、状態・検査結果JSONなど | 子プロセスでGit・Node.js、Playwrightは記録値、HTTPSは検査用。委譲先は各行参照 | 79 |
| fff-transition-continuity-narrative-clarity.mjs | 2143 | 全編試写版のカット境界と字幕・語りの対応を調整し検査 | build、smoke、validate [結果] | 全編のモデル・元画像・派生画像・スタイル定義 | 明瞭化版MP4、HTML、境界・字幕対応CSV、検査JSON | sharp、Playwright、子プロセスでffmpeg・ffprobe、HTTPはSVG | 1 |
| generate-doc-nav.mjs | 242 | Markdownを分類しMkDocsの目次案を作る | [--out パス] | リポジトリ内のMarkdownのパスと見出し | nav のYAML断片を標準出力またはファイルへ | Node.js標準のみ | 2 |
| fff-beat2-visual-treatment-pilot.mjs | 680 | 第2幕の画面案と参照元をまとめて検査 | 検査 [結果] | 制作指示、絵コンテ、参照素材 | HTML、JSON、マニフェスト、検査結果 | Node.js標準のみ、HTTPSは出典・ライセンス・異常例 | 0 |
| fff-beat4-composition-counterexample.mjs | 580 | 第4幕の3ショットの構図と反例を検査 | capture-browser-evidence、検査 [固定結果] | 既存の構図・画像・絵コンテ・制作指示 | 画面、マニフェスト、結果JSON | Playwright、HTTPSは異常例 | 0 |
| fff-composition-expansion-wave2.mjs | 785 | 第5・6幕の7ショットの構図資料を組み立て検査 | build-package、capture-browser、検査 [固定結果] | 制作指示CSV、字幕CSV、絵コンテ、参照素材 | 構図JSON・HTML、対応CSV、画面、結果JSON | Playwright、HTTPSは出典・ライセンス・異常例 | 0 |
| fff-integrated-visual-production-package.mjs | 446 | 各幕の構図を全編のショット順に統合 | build、capture、検査 [固定結果] | 各幕の構図資料、制作指示CSV | 統合JSON・HTML、順序・出典CSV、一覧画像、画面 | sharp、Playwright（Edge） | 0 |
| fff-private-materialized-motion-previs.mjs | 1526 | 素材要件別に画面を描画し動きを付ける | build、finalize、render-family 要件ID、test、smoke、validate [結果] | 試写タイムライン、権利確認資料、素材定義 | 素材画像、対応CSV、MP4、再生HTML、検査JSON | sharp、Playwright（Edge）、子プロセスでffmpeg・ffprobe | 0 |
| fff-production-storyboard-brief.mjs | 1615 | 制作指示から絵コンテ用の資料を構成して検査 | 直接CLIなし。runProductionStoryboardBriefCommand に command（検査）、inputPath、outputPath | 制作指示一式、検証時は記録済み結果 | 絵コンテHTML・JSON、マニフェスト、検査結果 | Node.js標準のみ | 0 |

## 次のカード案

- `fff-private-previsualization-timeline.mjs` — `timeToSeconds`、`timelineClipHtml`
- `fff-private-full-raster-candidate.mjs` — `encodeBaseMotionClip`
- `fff-transition-continuity-narrative-clarity.mjs` — `applyTransition`、`normalizedPixelDifference`
- `fff-private-raster-case-digest.mjs` — `layoutCaption`、`parseSrtTime`
- `fff-private-pipeline.mjs` — `receiptValidation`、`resumeRun`
