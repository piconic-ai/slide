# プレビュー専用の置き場所の設計

作っている途中の画面を、依頼者が、どこからでもスマホで確かめるための置き場所である。本番とは別の Worker `slide-preview` を、`https://preview.slide.community` に 1 つだけ持つ。

この置き場所は、読者や作者から見える結果を持たない。そのため、機能の仕様(`docs/features/`)は作らず、確かめる条件をこの文書の [受け入れ条件](#受け入れ条件) に書く。

作る順番は [#1799](https://github.com/piconic-ai/slide/issues/1799) にある。

## 全体の形

| もの | 本番 | プレビュー |
| --- | --- | --- |
| Worker | `slide` | `slide-preview` |
| ページのホスト | `slide.community` | `preview.slide.community`(Cloudflare Access を通った人だけ) |
| スライドの中身のホスト | `d-<版>.slideusercontent.com` | `d-<版>-preview.slideusercontent.com` |
| D1、R2 | 本番のもの | 専用のもの |
| データ | 作者のスライド | 架空の作者の見本 |
| 反映 | リリース PR の merge([リリースの流れの設計](release-flow.md)) | `pnpm deploy:preview-site`([反映](#反映)) |
| 定時の処理 | ある | ない |

設定は `preview-site/cloudflare.config.ts` にある。本体の設定(`cloudflare.config.ts`)を読み、本番だけのもの(名前、D1、R2、ドメイン、route、回数を数える場所、計測、運営の画面、AI Gateway)を替えるか外す。本体に binding を足すと、ここにも足される。本番のものが混ざっていないことは、`preview-site/apart.mjs` が決まりを持ち、CI のテストと、置く命令の両方が確かめる。知らない種類の binding が増えたときも、ここで止まる。D1 と R2 は、名前が `slide-preview` で始まるものだけを受け付ける。見本を入れるときに、中身を全部消すためである。

Browser Rendering、Images、Workers AI は、account に 1 つの枠を、本番と分け合う。見本のスライドは 14 本で、撮った表紙は版の ID で使い回すので、使う量は小さい。本体の画面をそのまま確かめるために、外さない。

本番の流れは、何も変えない。

## スライドの中身のホスト

スライドの中身は、版ごとに別の origin で配り、iframe の中に閉じ込める([読者向けの配信と内部 cache](f03-sharing.md#読者向けの配信と内部-cache))。プレビューでも、この隔離をそのまま確かめられるようにする。

- 設定は、本番と同じ `CONTENT_ORIGIN` である。プレビューでは `https://*-preview.slideusercontent.com` と書く。`*` は、版の名前が入る場所を表す。本番の `https://slideusercontent.com` の読み方は変わらない。
- ホストの組み立てと読み取りは、`src/preview/content-hosts.ts` と `src/preview/origin.ts` だけが行う。CSP では、どの版でもよいことを `https://*.slideusercontent.com` と書く。
- 片方の Worker は、もう片方のホストを、自分の版として扱わない。管理の画面も出さない(404)。
- ドメイン全体を、自分たちのものとして扱う。作者が外部のスライドとして登録することや、表紙を取りに行くことは、どちらの Worker のホストでも断る。
- Chromium は、URL のホストの `*` を `%2A` に置き換えて読む。ブラウザーで動くコードは、設定を URL として読まず、文字のまま扱う。
- 証明書と DNS は、`*.slideusercontent.com` のものが、そのまま使える。1 段のラベルだからである。`d-<版>.preview.slideusercontent.com` のように 2 段にすると、別の証明書が要る。

本番の route `*.slideusercontent.com/*` と、プレビューの route `*-preview.slideusercontent.com/*` は、どちらも同じホストに合う。Cloudflare は、より具体的な route を選ぶ([Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/))が、この形の例は文書にない。最初の反映で、`slide-preview` が答えることを確かめる。本番が答えるようなら、プレビュー用のドメインを別に取り、`CONTENT_ORIGIN` を替える。

## 見本のデータ

- 架空の作者、集まり、コミュニティ、スライド、引用、付箋を、`preview-site/sample/` に書いておく。本番のデータも、実在の人の名前と写真も使わない。
- 書いてあるのは、人(`people.ts`)、スライド(`slides.ts`)、集まりとコミュニティ(`gatherings.ts`)、記事・付箋(`words.ts`)である。`rows.ts` が、それを表の行にする。行の形は `src/db/schema.ts` から決まるので、列が合わなければ型検査で分かる。
- 見本のスライドは、16:9 のページを、どんな形の画面でも、まんなかに収まる大きさで出す(`deck-html.ts`)。絵と文字の大きさは、画面ではなくページから決める。スライドを作る道具の多くと同じである。スマホの全画面は縦に長く、画面の高さから絵の大きさを決めると、絵が題名に重なる。
- 引用の行は、手で書かない。サービスと同じ関数で、スライドの HTML と記事のリンクから読み取る。
- `build.ts` が、ビルドのときに、`migrations/` を全部当てた空のデータベース(Node の SQLite)に行を入れ、表・行・索引・トリガーを SQL の文として書き出す。トリガーが作る行も、ここで入る。
- 日付は、ビルドした時から数えて戻る。「3 時間前に公開」が、いつ置いても 3 時間前になる。スライドの ID は、中身が同じなら変わらない。撮った表紙を使い回すためである。
- Worker は、置かれた版の見本がまだ D1 に入っていないと、最初の要求のときに、D1 を空にして入れ直す(`preview-site/src/fill-store.ts`)。置いた直後の確認が、その最初の要求になる。表の入れ替えは 1 回のまとまりで行うので、途中の状態は見えない。入れ直すのは、いちどに 1 つの要求だけで、ほかの要求は、終わるのを待つ。途中で失敗したら、次の要求が、はじめからやり直す。だから、ブランチごとに migration が違っても、いつも動く。試しに貼った付箋などは、新しい版を置くと消える。

## ログイン

- 人が開けるのは、Cloudflare Access を通った後だけである。Access が要求に付ける署名を、Worker でも確かめる(`verifyAccessToken`。運営の画面と同じ)。
- 確かめられた人がページを開くと、見本の作者「ゆず」としてログインした状態になる。`/_as/reader` を開くと、ログインしていない読者として見られる。この見え方は、次に選び直すまで、その端末に残る。
- 「ゆず」に戻るには、いつもどおり「ログイン」を押す。ログインのページで、どのメールアドレスを入れても、「コードを送る」を押すだけで「ゆず」としてログインし、もとのページに戻る。この置き場所からは、メールを送れないためである。`/_as/author` を開いても、同じように戻る。
- ログインの署名に使う鍵は、Worker が最初に 1 回だけ作り、専用の D1 に置く。だれも設定しなくてよい。
- この仕組みと、データを入れ直す仕組みは、プレビュー用の入口(`preview-site/src/`)だけに置く。本番の Worker の束には入らない。
- スライドの中身のホストには、Access を付けない。Safari は、iframe の中の別のサイトに cookie を渡さないので、付けると中身が表示されない。届くのは公開した見本だけである。下書きの中身は、本番と同じく、ページが渡す使い捨ての合言葉がないと出ない。

## 反映

リポジトリのいちばん上で `pnpm deploy:preview-site` を動かす(`preview-site/deploy.mjs`)。次の順に進み、どこかで失敗したら止まる。

1. ビルドする。見本のデータも、ここで作る。
2. 設定に本番のものが混ざっていないことと、ビルドした設定がそれと同じであることを確かめる。違えば、置かない。
3. `cf deploy --prebuilt` で置く。
4. 外から見て確かめる。ページの前に Cloudflare Access が立っていること、スライドの中身のホストに、いま置いた `slide-preview` が答えることの 2 つである。プレビューの応答には、見本を作った時刻が `X-Preview-Site` で付くので、この命令が作ったものかどうかを、それで見分ける。

`--dry-run` を付けると、3 の手前で止まる。CI は、どの PR でもこれを動かす(`pnpm check:preview-site-build`)。ほかの引数は受け付けない。

- 動かすには、Cloudflare にログインした `cf` が要る。依頼者は、2027-01-01 に、エージェントがこの命令で `slide-preview` を置き直すことを許した。許したのは、この Worker だけである。同じログインは本番も変えられるので、ほかの `cf` の命令で、作る・変える・消すことはしない。
- 置くのは、`main` に、見てほしい変更を合わせたものである。本番の流れ(リリース PR、`release` ブランチ)とは、関係がない。
- 鍵を `slide-preview` だけに絞るなら、Worker を 1 つ選んだ Editor の token を作り([Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/workers/))、GitHub Actions から同じ命令を動かす。token は、決まったブランチの run だけが読める Environment に置く。Workers Builds は、まだこの token を使えない。

### 最初の 1 回

2027-01-01 に、次の 3 つを作った。どれも、本番のものとは別である。作り直すときも同じである。

| 作るもの | 命令 |
| --- | --- |
| D1 `slide-preview` | `cf d1 create --name slide-preview --primary-location-hint apac` |
| R2 `slide-preview-uploads` | `cf r2 buckets create --name slide-preview-uploads --location-hint apac` |
| Access のアプリ「slide preview」 | `cf zero-trust access applications create`。ホストは `preview.slide.community`。通れる人は、運営の画面と同じ policy「slide operators」を使い回す。1 度通ると 30 日もつ(`720h`) |

D1 の ID と、Access のアプリの `aud` を、`preview-site/cloudflare.config.ts` に書く。どちらも秘密ではない。3 つは、infra リポジトリに取り込む(`pulumi import`)。Worker、ドメイン、route は、最初の反映が作る。

やめるときは、Worker `slide-preview`、D1、R2、Access のアプリを消す。本番には影響しない。

## 受け入れ条件

ID は `PRV-AC<番号>` の形で付ける。テストの名前の先頭に ID を入れる。

| ID | 条件 | 確かめるもの |
| --- | --- | --- |
| PRV-AC1 | 反映の命令で変わるのは、Worker `slide-preview` だけである。本番の Worker、D1、R2、route は変わらない | `preview-site/apart.mjs`(置く前と CI で確かめる)。最初の反映の前後で、本番の Worker の版と、本番のホストの答えを見比べる |
| PRV-AC2 | `slide-preview` の設定に、本番の D1、R2、ドメイン、route、計測、定時の処理が 1 つも入らない | `preview-site/config.pure.test.ts` |
| PRV-AC3 | `https://preview.slide.community` は、Cloudflare Access を通った人だけが開ける。検索に載らない | `preview-site/src/site.test.ts`、`preview-site/checks.pure.test.mjs` |
| PRV-AC4 | Access を通った人が開くと、見本の作者としてログインしている。ログインしていない読者としても見られる | `preview-site/src/site.test.ts` |
| PRV-AC5 | スライドの中身は、`CONTENT_ORIGIN` の `*` に版の名前を入れたホストから届き、ページの CSP が、それを許す。同じドメインを使うもう 1 つの Worker のホストは、どちらの Worker でも、版としても管理の画面としても答えない | `src/preview/content-hosts.pure.test.ts`、`src/preview/origin.pure.test.ts`、`src/offline/limits.pure.test.ts`、`src/site/service-origins.pure.test.ts`、`src/metrics/referrer.pure.test.ts`、`src/operator/config.pure.test.ts`、`src/share/viewer.test.ts` |
| PRV-AC6 | 新しい版を置くと、データは見本の最初の状態に戻る。入れ替わりの間に前の版が答えても、新しい見本は元に戻らない | `preview-site/src/site.test.ts` |
| PRV-AC7 | 家の外の iPhone の Safari で、トップ、集まり、スライドが開く | 人の確認 |
| PRV-AC8 | 見本は、いまの `migrations/` の形に合い、行が指すものがすべてある。登壇先と引用の一覧には、スライドと記事に書いたものがそのまま出る。見本の中の住所は、見本のページか、どこにもつながらないものだけである | `preview-site/sample/build.test.ts`、`preview-site/sample/served.test.ts`、`preview-site/sample/sql.pure.test.ts` |
| PRV-AC9 | `/_slow` を開くと、10 分のあいだ、表紙が 1〜4 秒遅れて届く。もう一度開くと、元に戻る。表紙を待つあいだの見え方を確かめるためである。本番にはない | `preview-site/src/late-covers.pure.test.ts`、`preview-site/src/site.test.ts` |
| PRV-AC10 | ログインしていないとき、ログインのページで「コードを送る」を押すと、見本の作者としてログインし、本番のログインと同じページに戻る。コードは求めない | `preview-site/src/site.test.ts` |
| PRV-AC11 | 見本のスライドは、16:9 でない画面(スマホの縦の全画面など)でも、ページの形と、ページの中の絵と文字の並びが、16:9 の画面と変わらない | `preview-site/sample/deck-html.pure.test.ts` |

## 決めたこと

2027-01-01 に、依頼者が、出先のスマホからもプレビューを見たいと決めた。「プレビュー環境と、PR ごとのプレビュー版は作らない」(D-156)を、この置き場所について変える。

- 置き場所は 1 つにする(依頼者の決定)。URL がいつも同じで、開き直すだけでよい。
- 落とした案: Cloudflare の Worker Previews で、PR ごとに URL を出す。Previews は Worker の route を受けないので、スライドの中身のホストに対応できない([Resources and isolation](https://developers.cloudflare.com/workers/previews/resources/))。中身のホストをこの置き場所に任せれば、あとから足せる。
- 落とした案: 自宅の Mac への道を、外に開く(トンネル、VPN)。Mac が動いていないと見られない。
- 負荷試験(D-142)には使わない。見本のデータしかなく、反映のたびに消えるためである。
