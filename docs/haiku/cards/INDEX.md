# FastFictionFactory の Haiku 作業カード一覧

回す順は上から。最初の3枚（HK-FF-001〜003）は互いに依存しない。基準 branch は `codex/video-production-map`。

| ID | 種類 | 終わると分かること | Status |
|---|---|---|---|
| [HK-FF-001](HK-FF-001.md) | 構造の書き出し | `tools/fff-state.mjs` の70個のサブコマンドのうち、どれが今の入口で、どれが過去の検査か | 止めた（決まり R2） |
| [HK-FF-002](HK-FF-002.md) | 調査 | `tools/` の18本が何をし、生成・ネットワークを使うか | [board](../../../board/cards/HK-FF-002.md) へ移した |
| [HK-FF-003](HK-FF-003.md) | 定型の検証 | `tests/` の6本の結果と所要時間、失敗の原因の分類 | [board](../../../board/cards/HK-FF-003.md) へ移した |
| [HK-FF-004](HK-FF-004.md) | 調査 | `artifacts/`（約151MB）のどれがどこから参照され、どれが参照されていないか | 止めた（決まり R2） |
| [HK-FF-005](HK-FF-005.md) | 調査 | 判断地図と用語集 `GLOSSARY.md` の食い違い | 止めた（決まり R2） |
| [HK-FF-006](HK-FF-006.md) | 調査 | `AGENTS.md` が読ませる文書と判断地図の参照切れ | 止めた（決まり R2） |

カードを足すときは `../CARD_TEMPLATE.md` から作り、この表に1行足す。Status は各カードの `Status:` 行が正本で、この表は検収のときに上位が合わせる。
