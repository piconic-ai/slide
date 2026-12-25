# 海外の読者も待たずに開く仕組みの実装設計

[海外の読者も、待たずにスライドを開く](../features/f51-global-reading.md)の実装設計。状態は、F51-AC7(#1427)と、読み始めの選び方(#1426)を実装済みで、本番の D1 の read replication は 2026-12-17 に有効にし、同日 08:34 UTC の v0.4.44 から読み出しが複製に向いている([本番で有効にする](#本番で有効にする))。

## いまの構造

- 本番の D1(`slide`)の主はアジア太平洋(`APAC`)にある。2026-12-17 に read replication を有効にし、同日 08:34 UTC の v0.4.44 から読者の読み出しが複製に向いている。
- Worker は、読者に近い Cloudflare の拠点で動く。配置の設定(Smart Placement など)はない。主の D1 への問い合わせは、そのたびに `APAC` まで往復する。
- 読者が通る経路は、D1 を順に何度も呼ぶ。
  - 版のファイル(`src/preview/content-routes.ts`): 1 ファイルごとに、許可の判断に使う行と、ファイルの行を、順に 2 往復で読んでいた。ファイルの中身は cache から返っても、この 2 往復は毎回かかった。いまは 1 往復にまとめてある(F51-AC7、[下](#版のファイルの往復を-1-回にするf51-ac7))。
  - 共有 URL(`src/share/answer-shared-routes.ts`): `routeByHolder`、`versionShown`、`Promise.all(...)` の順に、少なくとも 3〜4 往復する。
  - トップ(`src/site/home-cache-routes.ts`): HTML は cache から返るが、`readHomeGeneration` で毎回 1 往復する。

測った数字は、[仕様の利用場面](../features/f51-global-reading.md#利用場面)にある。

## 方針

D1 は 1 つのまま、[read replication](https://developers.cloudflare.com/d1/best-practices/read-replication/) を有効にする。複製から読むのは、Sessions API(`env.DB.withSession(...)`)で始めた問い合わせだけなので、request ごとに、どこから読み始めるかを入口で決める。

### どこから読み始めるか

入口は `src/app/routes.tsx` の `fetch` である。ここで `originOf` が request の origin(運営の host、管理 origin、版の origin)を決め、`withReadSession` が読み始めを決めて、`env.DB` をその session に差し替えてから `dispatch` に渡す。cron(`src/app/cron-routes.ts`)は `fetch` を通らないので、変わらない(F51-AC6)。

読み始めは、判別可能な union で表す(純粋。`src/db/read-start.ts`)。

```ts
type ReadStart =
  | { kind: 'primary' } // env.DB as is: the operator host
  | { kind: 'primary_first' } // withSession('first-primary')
  | { kind: 'nearest' } // withSession('first-unconstrained')
  | { kind: 'after'; bookmark: string } // withSession(bookmark)
```

`readStartOf` が、origin の種類、method、path、`Authorization` ヘッダーの有無、ログインの cookie と作者の下見の cookie の有無、書き込みのあとの cookie の値から決める。表は上から順に当てはめる。

| request | 読み始め | 受け入れ条件 |
| --- | --- | --- |
| 運営の host | `primary` | F51-AC6 |
| 管理 origin の `GET`・`HEAD`、書き込みのあとの cookie なし | `nearest` | F51-AC1 |
| 管理 origin の `GET`・`HEAD`、書き込みのあとの cookie あり | `after` | F51-AC4 |
| 管理 origin の、それ以外の method | `primary_first` | F51-AC3 |
| 管理 origin の `GET`・`HEAD` のうち、`Authorization` ヘッダーを持つもの、またはエージェントのファイルの URL(`/mcp/files/…`) | `primary_first` | F51-AC11 |
| 版の origin、作者の下見の cookie(`PREVIEW_COOKIE`)あり | `primary` | F51-AC5 |
| 版の origin、それ以外 | `nearest` | F51-AC2 |

cookie の値は、境界で解析する。D1 の bookmark の形に合わない値は、無いものとして扱う。

### session を `D1Database` として渡す

`withSession` が返す `D1DatabaseSession` は、`prepare` と `batch` を持つが、`exec`、`dump`、`withSession` を持たない。アプリは `exec`・`dump`・`withSession` を使っていない(2026-12-17 に確かめた)。drizzle の D1 の driver も、`prepare` と `batch` だけを呼ぶ。

店の関数は、引数に `D1Database` を取る(約 390 か所)。これを変えないために、session を `D1Database` として渡すアダプターを置く(store。`src/db/read-session-store.ts`)。アダプターは、`prepare` と `batch` を session に渡し、`withSession` を元の binding に渡す。`exec` と `dump` は、主の D1 に送らずに例外を投げる(使う箇所が増えたら、テストで気づく)。drizzle の型が `D1DatabaseSession` を受け付けないことも、このアダプターで吸収する。

アダプターは、最後の bookmark を返す `bookmark()` と、書き込みの文を準備したかを返す `wrote()` も持つ。`withReadSession` は、応答を返したあとで、これらを cookie に使う。書き込みの文かどうかは、文の先頭が `select` か `with` でないことで見分ける(`onlyReads`)。

session は、最初の問い合わせのときに開く。メンテナンス中の画面やヘルプのように、D1 を読まない request は、D1 に触れない。

### 書き込みのあとの画面(F51-AC4・F51-AC9)

管理 origin の request が書き込みの文を準備し、ログインしている人の request か、その応答でログインする(ログインの cookie を付ける)とき、`withReadSession` は、その request の session の bookmark を cookie に入れる。method は問わない。次の `GET` は、その bookmark から読み始める(`after`)。Sessions API は、session の中の問い合わせが、渡した bookmark より古い版を読まないことを保証する。そのため、ログインのあとの画面や、付箋を貼ったあとの一覧に、書き込んだ内容が出る。

| 属性 | 値 | 理由 |
| --- | --- | --- |
| 名前 | `__Host-db-bookmark` | `__Host-` で、管理 origin のほかの host と、`Path` の外から書き換えられないようにする |
| `HttpOnly`、`Secure` | 付ける | スクリプトから読む必要がない |
| `SameSite` | `Lax` | 書き込みのあとの移動(`303` など)で送られる |
| `Max-Age` | 300 秒 | 複製の遅れを越えれば要らない。長く残すと、読み始めを不要に主へ寄せる |

値は D1 の版を表す文字列で、利用者を識別しない(F51-AC9)。[プライバシーポリシー](../../src/legal/texts/privacy.ts)の第 7 条「本サービスを使いやすくするための情報を、利用者のブラウザに残します」に当たるので、規約は変えない。

`GET` の中で行う書き込み(通知を開いたときの既読、session の延長、下見の launch の発行)も、session を通して主の D1 に送られる。上の条件は `GET` にも当てはまるので、通知を開いたあとに別の画面に移っても、ベルの未読の数が戻らない。cookie を付けた `GET` の応答は、ログインの延長と同じく `Cache-Control: private, no-store` にして、共有の cache に入れない。

ログインしていない人には、cookie を付けない。ログインのコードを頼む `POST /login` は、登録したアドレスかどうかで書き込みが変わる。cookie の有無で、それが分からないようにする(F42-AC14)。ログインしていない読者の `GET` は D1 に書かない(閲覧の記録は Analytics Engine に書く)ので、読者に cookie は付かない。

エージェントと道具(MCP、アップロードの道具)は cookie を持たないので、bookmark を持ち回れない。接続した直後、権限を足した直後、版を置いた直後に読む行が、複製にまだないことがある。そのため、`Authorization` ヘッダーを持つ request と、エージェントがファイルを取り出す URL は、主の D1 から読む(F51-AC11)。

#### 並行する書き込み

同じブラウザーが書き込みを 2 つ並行して送り、応答が逆の順に届くと、cookie は、あとに届いた応答の、古いほうの bookmark で上書きされる。次の画面は、先に書いたほうを含まない複製から読みうる。サーバーは、もう一方の応答をすでに返したかを知らないので、直さない。起きるのは、並行する書き込みの応答が逆順に届き、かつ複製が遅れている間だけで、複製が追いつけば、次の画面で出る。

版の origin は管理 origin と別の site なので、この cookie は届かない。版の origin で読者が読むのは公開された内容だけで、遅れは許す([仕様の決めたこと](../features/f51-global-reading.md#決めたこと))。作者の下見は、主の D1 で読む(F51-AC5)。

### トップの cache

トップの gateway(`sharedHomeResponse`)は、`nearest` の session で `readHomeGeneration` を読む。HTML を組み立てる名前付き entrypoint(`AnonymousHome`)は、`ctx.exports` から別に呼ばれ、差し替える前の `env` を受け取るので、主の D1 で読む。

複製の世代が古いときの動きは、その世代の HTML が cache にあるかで分かれる。

- cache にあるとき: cache がそのまま答え、entrypoint は呼ばれない。読者は、複製の遅れの間、古い世代のトップを受け取る。これは、仕様で許した遅れに当たる([仕様の決めたこと](../features/f51-global-reading.md#決めたこと))。
- cache にないとき: entrypoint が、主の世代と、gateway が読んだ世代の違いを見つけて `409` を返す(今の作り)。gateway は cache を使わずに組み立て直す。古い世代の鍵で、新しい内容を cache に入れることはない。

ログイン中の人のトップも、だれも隠していなければ、スライドの一覧をこの cache から受け取る([匿名トップの中身の世代](home-generation.md#匿名トップの読み取りと検証))。D1 を順に待つ回数は、訪問者で 1 回、ログイン中の人で 5 回(うち 4 回は、だれかを確かめる分)である。cache にないときは、中身だけで 6 回かかる。`src/perf/home-round-trips.test.ts` が、増えないことを見る。

### 版のファイルの往復を 1 回にする(F51-AC7)

`readAccessFacts`(`src/preview/access-store.ts`)は、公開の状態と作者の下見の session を読む 2 つの文に加えて、request の path のファイルの行を読む文を、1 つの batch で送る。以前はファイルの行を別の関数(`readDeployedFile`)で、許可の判断のあとに読んでいた。許可の判断(`decideAccess`)は、今までどおり、R2 からファイルの中身を読む前に行う。許可されなかったときは、ファイルの行を使わずに捨てる。テストは、往復を数える包みで D1 を渡して確かめる(`src/preview/delivery.test.ts` の F51-AC7)。

### 複製がなくても動く(F51-AC8)

Sessions API は、read replication が無効な D1 でも動き、すべての問い合わせが主に行く。ローカルの D1 も同じである。そのため、コードの変更を先に本番に出し、あとで read replication を有効にできる。無効に戻すときも、コードを戻す必要はない。

## 地域ごとの待ち時間を読む

本番の Workers の記録(observability)から、`cf o11y telemetry query` で読む(F51-AC10)。次は、直近 7 日の共有 URL の `wallTimeMs` を、大陸ごとにまとめる例である。版のファイルは、`value` を `slideusercontent.com/` に変える。国ごとに見るときは、`groupBys` の `continent` を `country` に変える。

```sh
now=$(($(date +%s) * 1000)); from=$((now - 7 * 24 * 3600 * 1000))
cf o11y telemetry query --preview --ignore-series --body "$(cat <<EOF
{"queryId":"adhoc","timeframe":{"from":$from,"to":$now},"view":"calculations",
 "parameters":{"datasets":["cloudflare-workers"],
  "filters":[
   {"key":"\$workers.scriptName","operation":"eq","type":"string","value":"slide"},
   {"key":"\$workers.eventType","operation":"eq","type":"string","value":"fetch"},
   {"key":"\$workers.event.request.url","operation":"includes","type":"string","value":"slide.community/@"}],
  "calculations":[
   {"key":"\$workers.wallTimeMs","keyType":"number","operator":"median","alias":"p50"},
   {"key":"\$workers.wallTimeMs","keyType":"number","operator":"p90","alias":"p90"},
   {"key":"\$workers.cpuTimeMs","keyType":"number","operator":"median","alias":"cpu50"},
   {"operator":"count","alias":"n"}],
  "groupBys":[{"type":"string","value":"\$workers.event.request.cf.continent"}],
  "limit":20}}
EOF
)"
```

- 記録は抜き取りなので、`n` は request の数そのものではない。比べるのは中央値と 90% である。
- 共有 URL には、検索エンジンの巡回(北米が多い)も入る。
- `wallTimeMs` は Worker が応答を返すまでの時間で、読者の画面に出るまでの時間ではない。D1 の待ちの増減を比べるのに使う。

どの拠点の複製が答えたかは、D1 の結果の `meta.served_by_region` と `meta.served_by_primary` でわかる。read replication を有効にしたあと、一度だけ確かめるときに使う。記録に残す仕組みは作らない。

## 本番で有効にする

2026-12-17 に有効にした。

本番の D1 の設定を変えるので、依頼者が行う。エージェントは行わない。

1. F51-AC1〜AC6・AC8・AC9 の変更が、リリース PR の merge で本番に出ていることを確かめる。
2. 有効にする前の数字を、上の手順で記録する。
3. `cf d1 edit <D1 の ID> --read-replication-mode auto` で有効にする。D1 の ID は `cloudflare.config.ts` にある。
4. `cf d1 get <D1 の ID>` の `read_replication.mode` が `auto` であることを確かめる。
5. 数日おいて、同じ手順で数字を読み、有効にする前と比べる。

無効に戻すときは、`--read-replication-mode disabled` にする。複製が止まるまで最大 24 時間かかるが、その間もコードはそのまま動く(F51-AC8)。

## 確かめ方

| 確かめること | 層 |
| --- | --- |
| `readStartOf` が、表のとおりに読み始めを決める。壊れた cookie、空の cookie、`HEAD`、運営の host、エージェントのファイルの URL に似た path。`keepsBookmark` の組み合わせ、`onlyReads` | Vitest(`src/db/read-start.pure.test.ts`) |
| アダプターが、`prepare`・`batch` を session に渡し、`exec`・`dump` で例外を投げる。bookmark から始めた session が、その書き込みを読む | ローカルの D1 を通すテスト(`src/db/read-session-store.test.ts`) |
| request の種類ごとの読み始め(`withSession` に渡した値)。書き込みの応答に `__Host-db-bookmark` が付き、`GET` の応答には付かない。次の `GET` が、その値から読み始める | ローカルの HTTP・D1 を通すテスト(`src/app/read-session.test.ts`) |
| ログインした直後の画面が、ログインした状態で出る | ローカルの HTTP・D1 を通すテスト(主の 1 つしかないので、遅れは再現しない) |
| 版のファイルを 1 つ返すまでの往復が 1 回である | ローカルの D1 を、往復を数える包み(`src/cost/test-counting.ts`)で渡すテスト |
| 既存のテストが、すべて通る(F51-AC8) | CI |

### D1 を包むテスト

テストで `env.DB` を `Proxy` などで包み、`server.fetch` に渡すと、入口が `withSession` を呼ぶ。包みが `withSession` を元の binding に渡すと、session の問い合わせは包みを通らない。数える包みや、競合を起こす包みが、黙って効かなくなる。包みは、`withSession` で自分自身を返す(主の D1 を、包みを通して読む)か、`src/cost/test-counting.ts` のように session も同じように包む。

### 人の確認

- 本番で read replication を有効にしたあと、海外の拠点からの request で、`served_by_primary` が `false` になること。
- 有効にする前とあとの、地域ごとの待ち時間。
- 海外から書き込んだあとの画面に、書き込みが出ること(遅れは、ローカルでは再現できない)。
