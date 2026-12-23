# HK-FF-003　端末 J のテスト結果

2026-12-24 JST、Windows、Node.js v26.15.0、master の f7e5365。現存する全8ファイルを `node --test tests/<ファイル>` で1本ずつ実行した。時間はプロセス起動から終了までの実測値。実行前後の `git status --short` はともに空で、差分なし。

| tests/ 内のファイル | 終了コード | 通過 | 失敗 | 時間 (ms) |
|---|---:|---:|---:|---:|
| fff-assets.test.mjs | 0 | 4 | 0 | 535 |
| fff-case-digest-control-plane-convergence.test.mjs | 0 | 10 | 0 | 1236 |
| fff-case-digest-control-plane-integration-evidence.test.mjs | 0 | 13 | 0 | 1436 |
| fff-export.test.mjs | 0 | 8 | 0 | 15873 |
| fff-private-pipeline.test.mjs | 1 | 0 | 6 | 3389 |
| fff-project.test.mjs | 0 | 12 | 0 | 1197 |
| fff-studio.e2e.mjs | 1 | 0 | 1 | 136 |
| fff-timing.test.mjs | 0 | 7 | 0 | 163 |

全61件中54件通過、7件失敗。各ログの `ℹ fail`（TAP の `# fail` 相当）の合計は7件で、表と下記の内訳に一致した。中断・スキップ・TODO は各0件。

## 失敗の内訳

最初の6件は旧作の fff-private-pipeline.test.mjs。先頭3件は同じ検査で止まった。後続3件は新規ビルドが完了しなかった影響とみられる。

| 試験名 | 分類 | 最初のエラーと根拠 |
|---|---|---|
| CLI syntax and read-only dry-run | 成果物の食い違い | `PREDECESSOR_INTEGRITY_BLOCKER: protected package or historical result differs from the readiness baseline`。validate-integrated-visual-production-package が保護対象または過去の結果と基準値の不一致を報告した。 |
| fresh build and complete status | 成果物の食い違い | `PREDECESSOR_INTEGRITY_BLOCKER`。新規ビルド中に同じ検査が基準値との不一致で終了した。 |
| deterministic interruption and receipt-preserving resume | 成果物の食い違い | `PREDECESSOR_INTEGRITY_BLOCKER`。中断用ビルドでも同じ検査が基準値との不一致で終了した。 |
| temporary copied corruption fixtures fail closed | 成果物の食い違い | `ENOENT: corrupted-source-fingerprint/source-fingerprints.json`。新規ビルドのコピーに改変対象のファイルがなく、破損検出まで進めなかった。 |
| status distinguishes stale and failed runs | 成果物の食い違い | `ENOENT: status-stale/receipts/03-resolve-canonical-timeline.json`。同じビルドのコピーに状態変更用の記録がなかった。 |
| resumable private pipeline acceptance | 不明 | `TypeError: Cannot read properties of undefined (reading 'passed')`。親試験の439行目で参照する freshVerification が未設定。新規ビルド失敗で136行目の代入に到達せず、親自体の環境・成果物の差は判定できない。 |
| tests\fff-studio.e2e.mjs | 環境（道具・パス） | `Error: Cannot find module 'playwright'`。NODE_PATH は未設定で、14行目の読み込みに失敗。ブラウザー操作は未実行。 |

基準値と異なる個別のファイルやハッシュはエラーに表示されなかった。旧作の検査は変更せず、依存も追加していない。
