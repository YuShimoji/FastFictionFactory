# 公開動画から分かることと、視聴者に確かめること

2026-12-13 に公式資料を確認。YouTube を例に、実例調査から試写へ渡す情報の扱いを整理した。

| 根拠 | 記録できること |
| --- | --- |
| 第三者の公開動画 | URL、公開日、YouTube 上の形式、尺、タイトル・サムネイル、再生画面で確認した画・音・字幕・構成、確認日時点に表示された再生数・高評価・コメント。コメントは書き込んだ人がその場で述べた反応として、引用元とともに扱う。表示がなければ未確認と記録する。 [動画の公開項目（YouTube Data API）](https://developers.google.com/youtube/data/reference/rest/v3/videos)・[公開コメント（YouTube ヘルプ）](https://support.google.com/youtube/answer/6000976?hl=en) |
| 投稿者側の YouTube Studio | 流入元、登録されたサムネイル表示回数とそのクリック率、平均視聴時間・平均視聴率、動画単位の維持率、Shorts のエンゲージ ビューや視聴を継続した割合。第三者の動画で使う場合は投稿者側からの共有が必要。Analytics API もアクセス権限が必要。 [コンテンツのパフォーマンス（YouTube ヘルプ）](https://support.google.com/youtube/answer/12220281)・[分析データの認可（Google for Developers）](https://developers.google.com/youtube/reporting/guides/authorization) |
| 想定視聴者との試写 | 想定した端末・画面・音の条件で書き出しを見てもらい、冒頭で何を期待したか、何が伝わったか、どの場面でどう感じたか、続けた・止めた理由を本人の言葉で聞く。停止・スキップした時刻は観察として残し、理由は本人が答えた範囲で記録する。試写結果はその参加者と条件の観察として扱う。 |

## Shorts と通常動画を比べる条件

- **分類と配信面を記録する。** 尺と縦横比は実例の特徴として記録し、形式は YouTube 上の表示で確かめる。Shorts の分類にはアップロード日やチャンネル種別も関係する。視聴経路は Shorts フィードや検索など、分かる範囲を記録する。 [3 分間の YouTube ショート（YouTube ヘルプ）](https://support.google.com/youtube/answer/15424877)・[流入元と形式別レポート（YouTube ヘルプ）](https://support.google.com/youtube/answer/12220281)
- **公開再生数は集計時点を添える。** 2025-03-31 に Shorts は再生開始・再プレイを最低視聴時間なしで計上する方式に変わった。2026-08-24 から通常動画を含む全形式が再生開始時点で計上され、2026-11-16 からはテレビでの同時視聴者数の推計も全形式の公開再生数に加わる。公開再生数は広告再生を含み得る。実例を並べる際は公開後の経過日数、観測日、形式を添え、変更前後の集計値や流入条件の異なる数値から視聴の深さや市場の優劣を推定しない。 [Data API の変更履歴（Google for Developers）](https://developers.google.com/youtube/data/revision_history)・[全形式への変更案内（TeamYouTube）](https://support.google.com/youtube/thread/433409976?hl=en&msgid=461322065)・[再生数の数え方（YouTube ヘルプ）](https://support.google.com/youtube/answer/2991785/how-engagement-metrics-are-counted?hl=en)
- **継続・離脱は指標の定義と対象を揃える。** Shorts のエンゲージ ビューは冒頭数秒以降も視聴が続いた回数で、ループを除く。Shorts の視聴を継続した割合は冒頭数秒を越えた割合で、通常動画の維持率レポートにある冒頭 30 秒時点の割合とは測る時点が違う。動画単位の維持率の谷には停止とスキップが含まれる。重要シーンのハイライトには尺 60 秒以上・100 再生以上などの条件がある。維持率を比較するときは近い尺で対象期間・指標の定義・視聴経路を揃え、公開再生数から離脱率を計算しない。 [形式別指標（YouTube ヘルプ）](https://support.google.com/youtube/answer/12220281)・[視聴者維持率（YouTube ヘルプ）](https://support.google.com/youtube/answer/9314415?hl=ja)

公開実例で気づいた演出は時刻付きの観察として残し、視聴者への効果は試写で確かめる問いにする。たとえば「冒頭で状況を字幕で示した」は公開動画から記録できる。「音を出せない場面でも、初見で状況が伝わるか」は、対象の視聴者と条件を定めて書き出しを試写する。
