# かんばん（board/）

このフォルダのカードは、どの担当（Claude・Codex・Antigravity・Haiku など）でも、どの端末（U9・J・Thank・クラウド）でも、1枚ずつ取って進める作業の一覧です。
カードは `board/cards/<ID>.md` の1ファイルで、gitが取り合いの鍵です。
先にpushできた取り方だけが有効です。

## 取る

1. `git pull --ff-only` で最新にする。
2. `status: ready` で、`depends` のカードがすべて `done`、`device`・`agent` が自分に合うものを、IDの若い順に選ぶ。
   `status: doing` でも `claimed_at` から `lease_hours` を過ぎたカードは、期限切れとして取ってよい。
3. `status: doing`、`owner: <担当>@<端末>`、`claimed_at: <UTCの時刻>` に書き換え、履歴に1行足して、そのカードだけをcommitしてpushする。
4. pushが拒まれたら、別の担当が先に取った。自分のcommitを捨てて1からやり直す。

Recordinatorがある端末では `recordinator board next --agent <担当> --device <端末>` が1から4をまとめて行う。

## 振り分けの決まり

- `board add --kind <種類>` は、カードの `kind`・`agent`・`prefer` を作業の種類から決める。
- `judge`（判断）・`design`（設計）・`accept`（検収）は、Claudeが取る。
- `implement`（実装）・`test`（試験の追加）は、Codexを優先する。
- `research`（調べもの）・`prep`（下準備）・`fetch`（取得や配置）は、Antigravityを優先する。
- 実装や調べものなどの5種類は、Codex・Antigravity・Haikuが取れ、`--prefer` で優先する担当を変えられる。
- `--kind` を省略して `--for-agent` を指定すると、その担当指定を使う。
- 両方を省略した場合、題名か `done_when` に判断・決め・設計・方針・検収・採否・見直し・レビューがあれば `judge` になる。
- これらの語が無いカードと、品質の盤・試験の結果・回答済みの問いから収穫したカードは `implement` になる。
- Claude（`claude` で始まる担当）への `board next` は、`review: claude`（旧値 `upper` を含む）の確認待ちと、`prefer` か `agent` に `claude` を含むカードだけを渡す。
- `review` の既定は、`kind` が `judge`・`design`・`accept` のカードや、公開・削除・force push・履歴の書き換え・支払い・権限・本番・通常版への反映を含むカードが `claude`、それ以外は `peer`（`--review` で明示可能）。
- 非Claudeの担当への `board next` は、自分以外が作った `review: peer` の確認待ちを先に渡す。
- 優先する担当が不在でも、予約の2時間が過ぎても、非Claude向けのカードはClaudeの `board next` へ渡さない。
- 非Claude向けでreadyから6時間以上たち、その `agent` の担当が誰も6時間動いていないカードは、`next` の `unattended` に並ぶ。
- Claudeが急いで非Claude向けを取る場合は、`unattended` を見て `board take <ID>` で名指しで取る。
- 非Claudeの担当への `board next` は、優先する担当が直近2時間に活動していれば、readyから2時間はその担当に残す。
- 非Claudeの担当では、優先する担当の活動が無いか2時間が過ぎたら、`agent` に合う他の担当も取れる。
- 確認待ちを渡されたら、試験と差分・`done_when` を確かめて `board accept` か `board reject --note <足りない点>` で閉じ、Claude 検収が要るときは `board escalate <ID> --note <理由>` で上げる。
- `peer` の検収で `reject` が2回続いたカードは自動で `review: claude` に上がる。
- `"card": null` が返ったら、`kept_for_others` で空く時刻を、`unattended` で6時間放置のカードを、`elsewhere` で別repoのカードを確認する。
- `elsewhere` も同じ決まりで選ばれるため、カードがあればそのrepoの自分のcloneで `board next` を実行する。
- IDを名指しする `board take` では、`prefer` による取り置きを待たずに取れる。

## 進める・終える・止まる

- 1度に持つのは1枚だけ。
- 長くかかるときは `lease_hours`（最大2時間）が切れる前に `claimed_at` を更新してpushする（`board renew`）。
  renew が無いまま切れたカードは、誰でも取れるうえ、収穫の巡回が `ready` に戻す（止まったセッションがカードを抱えたままにしない）。
- 終えたら `status: done` と、`done_when` を満たした証拠（commit・ファイル・リンク）を `result` に書いてpushする（`board done --result`）。
- 本人の判断が要るときは、推奨で先へ進めないかをまず考える。
  進めないときだけRecordinatorに問いを出し（`recordinator ask`）、カードを `status: blocked`、`blocked_reason`・`question` に問いのIDを書いてpushする（`board block`）。
  問いが閉じると `board unblock` で `ready` に戻る。
- 取得・配置・変換・実行は担当が行う。本人に回すのはログインなど本人にしかできない一歩だけ。
- 自分では終えられないと分かったら、理由を履歴に書いて `status: ready` に戻す（`board release`）。

## 端末のワーカー

J・Thankの初回セットアップは `powershell -NoProfile -ExecutionPolicy Bypass -File "<repo>\scripts\board-worker\setup-device.ps1" -Device J` の1行（Thankは `-Device Thank`）。
定期タスクは作業に使わない読み取り用の置き場（`<RunsRoot>\board-work\Recordinator`）の `board-worker.ps1` を実行する。
担当ごとに最後のrepoの次から巡回し、既定で55分のうち残り10分以上なら次の1枚に進む。`<RunsRoot>\board-workers\STOP` がある間は新たに取らない。
Unity作業は本文・題名にUnity、PlayMode、EditModeなどと明記する。全担当で鍵を共有する。Unityを使わないカードは `unity: no` で除外できる。
同じ理由で2回連続して返したカードは、前提の変更を履歴に記すまで自動取得を見送る。
未ログインなら表示されたコマンドを実行し、同じ行を再実行する。
Jは両担当で `J peek OK` が AnimationResearch・tachie-motion に出れば確認済み（カード無しでも成功）。
見つからないrepoは警告とセットアップ結果に残る。

## 自動で足す（収穫）

- `recordinator board harvest --repo .` が、測れる所からカードを足し、測れたら閉じる。
  - 品質の盤（`board/harvest.json` の `quality_boards`）: 不合格の基準1つにカード1枚。盤から行が消えたら閉じる。
  - 試験の結果（`junit` のJUnit XML）: 落ちた試験1つにカード1枚。通ったら閉じる。
  - Recordinatorで本人が答えた問い（`projects` のProject名、`questions_since` 以降）: 回答を作業に反映するカード1枚。問いのIDを書いたcommitがあれば閉じる。保留・後で・任せる等の回答はカードにしない。
- カードを取らずに入った作業（`board/out/<ID>.md` を足したcommitや、commit messageにカードのIDがあるもの）は、収穫がそのカードを確認待ち（review）にし、確認待ちの一覧に出す。
  取らずに作業すると、同じ作業を2人で重ねたり、終わった物が開いたままになったりするので、必ず取ってから始める。
- `recordinator board harvest-all` は、この端末に `board register` したすべてのrepoで同じことをする。
- 期限切れを戻した後、6時間取られないカードの優先担当を Codex → Antigravity → Haiku の順で変更する。端末指定がある場合は、ハートビートかカード履歴で確認できる担当だけを候補にする。
- 取れる状態で失敗履歴（release・expire・reject）が2回あるカードはClaudeの判断に回す。依存先が停止中ならカードも止め、依存先が ready または done に戻れば自動停止を解除する。
- 自動変更はカードの履歴に残し、`harvest` のcommitに含める。24時間履歴が動かなかったカードと扱いは、巡回結果と `digest --shared` のMarkdown・JSONで確認できる。
- 文章で書かれた次の一手（`CONTINUATION.md` など）は、担当が読んでカードにする（下の「AIでの収穫」）。

## AIでの収穫

1. `CONTINUATION.md`（無ければ状態文書）の「次の一手」と「未了」を読む。
2. 1セッションで終わり、`done_when` を測れる形で書ける作業だけをカードにする。
   本人の判断が要るもの、権利・公開・認証・支払い、取り返しのつかない操作はカードにしない。
3. 1回に足すのは3枚まで。`recordinator board add ... --source continuation:<短い名前>` で足す（同じ出所・ほぼ同じ題名の2枚目は道具が断る）。

## カードを足す

`recordinator board add --prefix <接頭辞> --title <題名> --done-when <測れる完了条件>`。
手で足すときは、既存のカードを写して `id` を次の番号にする。
`done_when` は、誰が見ても満たしたか分かる一行にする（「良くなった」ではなく「判定がaccept」「誤り率5%未満」）。

## 別repoに預ける

作業repoにカードのcommit/pushを入れたくないときは、預かり先repoの `boards/<名前>/cards/` にカードを置ける。

- 登録: `recordinator board register --repo <作業repo> --board-home <預かり先repo> [--board-name <名前>] [--push-hours 11-19]`
- 初期化（任意）: `recordinator board init --repo <作業repo> --board-home <預かり先repo>`
- 以後 `--repo <作業repo>` で呼ぶ `add`/`list`/`next`/`take`/`done`/`harvest` は預かり先のカードを読み書きし、預かり先へ pull/push する。
- カードには `workdir` が入り、`board next` の出力にも出る。`push_hours`（JST）時間外に取ったときは取得を止めず、`push_note` で「commit も push も時間内のみ」と伝える。
