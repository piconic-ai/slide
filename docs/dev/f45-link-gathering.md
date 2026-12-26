# リンクによる集約の実装設計

[同じリンクでスライドが集まる](../features/f45-link-gathering.md)の設計。同じ URL を関連リンクに持つスライドを、`/link/<URL>` の 1 つのページに並べる。実装は 12 本の PR に分けた(下の「PR の積み方」。計画は [issue #737](https://github.com/piconic-ai/slide/issues/737))。どの節も、実装済みのことを書いている。確かめていないこと、仕様に書かれていない扱いは、その節に書いた。

[作者が登録した外部スライド](../features/f47-author-external-slides.md)の公開中の関連リンクも、イベントと通常の URL の集約に含める。ページを表示する条件、作者数、資料の並び、ブロックとミュートの扱いはアップロードしたスライドと共通である。外部資料のカードは作者名と元の URL を含む正規の共有先へ移る。公開を止めた資料は集約の対象から外れる。

## ファイルの分担

| ファイル | 層 | 役割 |
| --- | --- | --- |
| `src/links/url-rules.ts` | 純粋 | サイトごとの規則。集めるときだけ除くクエリ(`gatheredWithout`) |
| `src/links/normalize.ts` | 純粋 | 比べる形(`normalizedUrlOf`)。中身は、除く名前を足せる `comparedUrlOf` |
| `src/links/gather.ts` | 純粋 | 集める鍵(`gatherKeyOf`)、書かれたホスト名(`linkHostOf`) |
| `src/links/link-address.ts` | 純粋 | `/link/` の後ろの読み方(`parseLinkPath`)、引く鍵と正規の形(`linkTargetOf`)、ページの path(`linkPagePath`、`eventPagePath`)、イベントを引く鍵(`eventKeysOf`) |
| `src/routes/link/[...rest].get.ts`、`src/routes/link/index.get.ts` | routes | `GET /link/*`、`GET /link` |
| `src/links/link-page-store.ts` | store | 鍵からイベントを引く(`findEventIdsByKey`)、Luma の番号から名前への対応(`findAliasedKey`)、ページの読み出し(`readLinkPage`。イベントは `readEventPage`、イベントでないリンクは `readGatheredPage`)、番号から転送先を引く(`findShownEventUrl`)、一覧の行に最初の題名を足す SQL(`firstPublicTitle`)、1 本のスライドの関連リンクのうちページの出ているもの(`listShownLinks`) |
| `src/links/link-missing-page.tsx` | pages | 「まだありません」のページ(F45-AC40、F45-AC29) |
| `public/share.js` | ブラウザー | フッターの言語の切り替えの行き先を、`/link/…` では `/link?to=…` にする |
| `src/links/link-page.tsx` | pages | ページ(`linkPageBody`、`linkPageTitle`) |
| `src/links/link-heading.ts` | 純粋 | 見出し(`headingOf`)、サイト名(`siteNameOf`)、元のページへのリンクの文と行き先(`sourceLinkTextOf`、`sourceOf`) |
| `src/routes/events/[id].get.ts` | routes | `GET /events/:id` の 301 |
| `src/events/store.ts` | store | 1 本のスライドの入っているイベント(`listDeckEvents`) |
| `src/communities/store.ts` | store | コミュニティに入るリンクとスライドの条件(`linkInCommunity`、`deckInCommunity`)。イベントだけの条件(`inCommunity`)も残る |
| `src/communities/event-communities-store.ts` | store | イベントでないリンクのページに出すコミュニティ(`findLinkCommunity`) |

`src/links/link-address.ts` は、イベントの形の判定と鍵に `src/events/event-url.ts` の `isEventAddress`、`eventRefOf` を使う。どちらも純粋なファイルで、`src/links/kind.ts` がすでに同じ向きで読み込んでいる。

## 受け付ける書き方と正規の形

正規の形は、scheme を省いた `/link/<ホスト名><パス>[?クエリ]`(F45-AC31)。`parseLinkPath(rest)` は、`/link/` の後ろ(path とクエリ。復号していないもの)を、次の順で読む。

1. `https%3A`、`http%3A` で始まる(大文字小文字を問わない)なら、全体を `decodeURIComponent` で 1 度だけ復号する。復号できなければ断る。
2. 空白と制御文字を含むものは断る(関連リンクの入力の `parseHttpsUrl` と同じ)。
3. 先頭の `https://`、`http://`、`https:/`、`https:` を外す(大文字小文字を問わない)。
4. 残りが別の scheme の形(`javascript:`、`data:`、`mailto:`、`ftp:`)なら断る。`example.com:8443/a` のような、ホスト名とポートは通す。
5. `https://` を付けて `new URL` で読む。読めない、ユーザー名かパスワードがある、ホスト名に空の区間がある(`.`、`example.com..`)、2032 文字を超える、正規の形が 2032 文字を超える、のどれかなら断る(F45-AC13)。2032 文字は、関連リンクの URL の上限(2000 文字)に、サイトの規則が足す文字(`youtu.be/ID` が `youtube.com/watch?v=ID` になって 12 文字増えるのが最大)の余裕 32 文字を足したもの。関連リンクから作るページの path は、正規の形のまま、もう 1 度読める。

断るときは理由を返さない。入れられた文字列を、画面にも転送先にも出さないためである。

`linkTargetOf(url)` は、読めた URL から次の 5 つを返す。

| 項目 | 内容 |
| --- | --- |
| `rest` | 正規の形の、`/link/` の後ろ。鍵から `https://` を除いたもの |
| `eventShaped` | connpass、Doorkeeper、Luma のイベントの形か |
| `eventKey` | 先にイベントを引く鍵。引かないときは `null` |
| `eventRest` | そのイベントのページの、`/link/` の後ろ。`eventKey` が `null` なら `null` |
| `gatherKey` | イベントに当たらなかったときに引く、集める鍵 |

- 鍵は、イベントの形の URL ではイベントの鍵(`eventRefOf` の `key`)、ほかは集める鍵である。1 度そろえた結果が別の形になることがあるので、変わらなくなるまで繰り返す。たとえば `a.b.connpass.com/event/007` は、比べる形にすると `connpass.com/event/007` になり、これはイベントの形なので `connpass.com/event/7` になる。`www.` は、1 度に 1 つしか外れない。変わらなくなるまで繰り返すので、正規の形をもう 1 度読んでも同じ形になり、転送は 1 回で終わる。繰り返しの上限は、読む URL の長さの上限(2032 文字)から決まる回数(`www.` 1 つが 4 文字なので 508 回と、余りの 12 回)で、必ず終わる。集める鍵(`gatherKeyOf`)も、同じく変わらなくなるまで繰り返すので、保存する鍵とページで引く鍵は一致する。
- `eventKey` は F45-AC35 のとおりに決める。イベントの形なら、クエリを除いたイベントの鍵で、`eventRest` は `rest` と同じである。ほかのサイトは、**書かれた URL**(比べる形にする前のもの)のホスト名とパスのイベントの鍵で、`www.` を残す(`https://www.example.com/conf`)。`eventRest` は、その鍵から `https://` を除いたものである。比べる形がクエリを残す URL(`example.com/conf?day=1`、`www.youtube.com/watch?v=ID`)は `null` で、集める鍵だけで引く。追跡用のクエリは、比べる形が除くので、クエリに数えない。
- 比べる形の規則を、イベントの識別に混ぜない。`https://loom.com/embed/x` の正規の形は `loom.com/share/x`、`https://vimeo.com/123/abc` は `vimeo.com/123?h=abc` だが、道具で種類を「イベント」にしたときの鍵は、書かれたとおりの `https://loom.com/embed/x`、`https://vimeo.com/123/abc` である。`www.example.com/conf` と `example.com/conf` は、別のイベントで、別のページになる。
- `eventPagePath(eventUrl)` は、イベント自身の URL(`events.url`)から、そのページの path(`/link/<eventRest>`)を作る。アプリがイベントへのリンクを作るときに使う。`linkPagePath(url)` は、イベントでないリンクのページの path(`/link/<rest>`)である。
- 経路(link2b)は、転送の前に `eventKey` でイベントを引く。見つかれば、開かれた経路が `eventRest` と違うときだけ `/link/<eventRest>` へ 301 し、同じならそのまま出す。見つからなければ、`rest` へ転送し、集める鍵で引く。
- `#` から後ろは、`new URL` が分け、鍵に入らない(F45-AC32)。ブラウザーは送らないが、全体をエンコードした書き方の中の `%23` は `#` として読まれ、同じく除かれる。path の中の `%23` は、path の一部のまま残る。
- `%41` と `A`、`%2F` と `/` は、別の URL として扱う(復号しない)。IDN は punycode、日本語の path とクエリは `%` の形になる(`new URL` の書き方)。
- `rest` は必ずホスト名で始まる。転送先の `/link/<rest>` が `//` で始まる外への転送にならない。

届き方を確かめるテストは `src/links/link-address.pure.test.ts` にある。

### 計画との違い

- 計画は「イベントの形ならイベントの鍵、ほかは集める鍵」の 1 度で正規の形を決めていた。上の 2 つの例で、正規の形を読み直すと別の形になるので、繰り返す形にした。
- Luma は、イベントの鍵がパスの大文字小文字を残し、比べる形は小文字にする(F27-AC71、F27-AC72)。`luma.com/AbC` の正規の形は `luma.com/AbC` のまま、`www.luma.com/AbC` は、比べる形を経るので `luma.com/abc` になる。
- ほかのサイトのイベント(道具で種類を「イベント」にした URL)の鍵は、`www.` を残す。計画は、正規の形から `eventKey` を作っていたので、`www.` 付きや、比べる形が書き換える URL(Loom、Vimeo)のイベントに当たらなかった。2026-11-28 に、レビューの指摘(#738、#741)を受けて、`eventKey` と `eventRest` を、書かれた URL から作る形に直した。
- 繰り返しは最大 8 回で打ち切っていた。`www.` を 9 個以上並べた入力で、転送が 2 回になるので、変わらなくなるまで進む形に直した(#738)。
- link2 は、イベントを引くときに、`www.` の無い鍵と有る鍵の両方を候補にしていた(`eventKeysOf`)。`www.` 有りと無しの別々のイベントが 1 つの path に着き、一方のスライドが見えなくなるので(#741)、候補をやめ、書かれたとおりの鍵 1 つだけを引く。

## 集める鍵

`gatherKeyOf(href)` は、比べる形(`normalizedUrlOf`)から、サイトの規則の `gatheredWithout` のクエリを除いたものである。YouTube は `t`、ニコニコ動画は `from`(F45-AC5)。`si`、`feature`、`pp`、追跡用のクエリ、`www.`、末尾の `/` は、比べる形がすでに除いている(F45-AC23)。1 本のスライドの中の重複の判定(F27-AC44)は、これまでどおり比べる形で行い、開始時刻を除かない。

`linkHostOf(href)` は、URL に書かれたホスト名(小文字、末尾の `.` なし、ポートなし)。`www.` は残す。コミュニティの紐づけ用リンクと、書かれたとおりのホスト名で照らすためである(F30-AC65)。

規則(`src/links/url-rules.ts`)を変えると、すでに保存した鍵と合わなくなる。規則を変える PR は、`gather_key` を作り直す migration を足す。

## データ

migration `0071_related_link_gather_key.sql` が、`related_links` に NULL を許す列を 2 つと、索引を 2 つ足す。`normalized_url`、1 本のスライドの中の重複の判定、イベントの表(`events`、`related_link_events`)と鍵は変えていない。

| 列 | 内容 | 索引 |
| --- | --- | --- |
| `gather_key` | `gatherKeyOf` の結果 | `related_links_gather_key` |
| `link_host` | `linkHostOf` の結果 | `related_links_link_host` |

- 新しい行は、`addLink`(`src/links/store.ts`)が、リンクを足す INSERT の中で 2 つの列を書く。行を作る経路は、ほかに無い。URL を書き換える経路も無いので、行ができたあとに鍵がずれることはない。
- すでにある行は、migration の SQL が埋める。`gather_key` は、`normalized_url` のホスト名(ポートを除く)が YouTube の規則のもの(`youtube.com`、`m.youtube.com`、`youtu.be`)なら `t` を、ニコニコ動画の規則のもの(`nicovideo.jp`、`sp.nicovideo.jp`、`nico.ms`)なら `from` を、クエリから除いたものである。除いて何も残らなければ `?` も落とす。ほかの行は `normalized_url` と同じ値になる。`link_host` は、`url` の `https://` から最初の `/` までのうち、ポートと末尾の `.` を除いたものである。
- 規則がホスト名を書き換えるとき、書き換えた先は同じ規則のホスト名である(`youtu.be` は `youtube.com` になる)。そのため、SQL は `normalized_url` のホスト名だけで規則を選べる。`gatherKeyOf` は規則を当てる前に `t`、`from` を除き、SQL は当てた後の形から除くが、どちらの規則もこの 2 つの名前を読まないので、結果は同じになる。
- migration は、列と索引を足し、足した列に値を書くだけである。`DROP`、`DELETE`、表の作り直しは無く、すでにある列の値は変えない。

### 規則を変えるとき

SQL は `src/links/url-rules.ts` の規則を写したものである。`gatheredWithout` か、比べる形の規則を変える PR は、すでにある行の `gather_key` を作り直す migration を足す(比べる形の規則を変えるときは、`normalized_url` を作り直したあとに)。`src/db/related-link-gather-migration.test.ts` が番人で、0070 までを当てた D1 に、いろいろな書き方の URL の行を入れ、残りの migration をすべて当てて、すべての行の `gather_key` が `gatherKeyOf(url)` と、`link_host` が `linkHostOf(url)` と同じことを確かめる。規則だけを変えて migration を足し忘れると、このテストが落ちる。

### NULL の行

2 つの列が NULL になる行は、次の 2 通りである。

| 行 | `gather_key` | `link_host` |
| --- | --- | --- |
| 0071 を適用してから新しい Worker が動くまでの間(と、Worker を 1 つ前の版に戻している間)に足された行 | NULL | NULL |
| `normalized_url` が NULL の行(0051 より前の Worker が足した行) | NULL | 値が入る |

読む側は、NULL を「集まらない」と扱う。`gather_key = ?` の条件に NULL の行は当たらないので、そのリンクは、ページにも、ページを出す条件の数にも入らない。NULL の行は、次に `gather_key` を作り直す migration で埋まる。それまでに埋めたいときは、`gather_key IS NULL` の行だけを埋める migration を足す。本番に NULL の行が何行あるかは、確かめていない。

## 経路

`GET /link/*`(`src/routes/link/[...rest].get.ts`)は、次の順で答える(F45-AC13 の順)。

1. `new URL(c.req.url)` の `pathname` と `search` から、`/link/` の後ろを取り、`parseLinkPath` で読む。断られたものは、共通の 404 のページ(`errorPage`)で答える。入れられた文字列は、本文にも href にも出さない。フッターの言語の切り替えは `/link?lang=…` を指す。
2. ほかのサイトの URL(イベントの形でないもの)は、転送の前に、書かれた URL の鍵(`eventKey`)でイベントを引く。一般公開中のスライドのあるイベントが見つかれば、届いた書き方が `eventRest` と違うときは `/link/<eventRest>` へ 301 し、同じならイベントのページを 200 で出す。見つからないとき(イベントが無い、一般公開中のスライドが無い)は、次へ進む。だれも入れていない URL と応答が同じになる。
3. 届いた書き方が正規の形と違えば、`/link/<正規の形>` へ 301(F45-AC31)。
4. イベントの形の URL で、`luma_event_aliases` に対応があれば、名前の URL の `/link/…` へ 301(F45-AC26)。
5. イベントの形の URL は、`eventKeysOf` の鍵でイベントを引き、一般公開中のスライドがあれば、イベントのページを 200 で出す(`readEventPageOf`、`linkPageBody`)。`Link`(hreflang)は付けない。`?lang=` がページを指さないためである。
6. 集める鍵で、イベントでないリンクのページを引く(`readGatheredPage`。link7)。
7. どれにも当たらなければ、「まだありません」のページを 404 で出す(F45-AC40)。URL は `<p>` の文字で出し、リンクにしない(F45-AC29)。

- イベントのページのフッターの言語の切り替えは、`/link?to=/link/<eventRest>` を指す。`GET /link` は、`to` が `eventRest` の書き方ならそこへ、ほかは正規の形へ戻す。
- 404 は、どちらも `screen_error` として数える(F40-AC14。`screen` は `/link/*`、`/link`)。
- 検索: `isIndexablePath` は `/link/` で始まる path を載せてよいとする(F45-AC36)。`noindexPrivate` は 200 と 304 だけを通すので、404 と 301 には `X-Robots-Tag: noindex, nofollow` が付く。
- 予約語: `link` を `ROUTE_HANDLES` に足した(F30-AC74)。`events` は、経路が残るので、残している。

## `/events/:id` の転送と、ページを出す条件

`GET /events/:id`(`src/routes/events/[id].get.ts`)は、番号からイベントを引き(`findShownEventUrl`)、一般公開中のスライドが 1 本でもあれば、`eventPagePath(events.url)` へ 301 で転送する(F45-AC9)。数字でない番号、無い番号、一般公開中のスライドの無いイベントは、共通の 404。見る人を当てないので、だれが開いても同じ応答になる。クエリ(`?lang=` を含む)は、転送先に持ち越さない。

- `events.url` は、`eventRefOf` が作る `https://` の URL である。`eventPagePath` は、connpass、Doorkeeper、Luma では正規の形、ほかのサイトでは書かれたとおりの鍵(`www.` を残す)の path を作るので、転送は 1 回で終わる。Luma の番号のイベントで、名前との対応があるものだけ、`/link/…` の側でもう 1 回転送される(F45-AC26)。
- ほかのサイトのイベントで、`www.` 有りと無しの両方がイベントになっているとき、それぞれの番号は、それぞれのページ(`/link/www.example.com/conf`、`/link/example.com/conf`)へ転送され、自分のスライドが並ぶ(#741 の指摘を受けて直した)。

`readEventPage`(`src/links/link-page-store.ts`)は、問い合わせを 2 つに分ける。

| 問い合わせ | 見る人のミュートとブロック | 決めるもの |
| --- | --- | --- |
| 一般公開中のスライドのリンク(保存の古い順) | 当てない | ページを出すかどうか、connpass の元のページへのリンクのグループ(最初のリンク)、「コミュニティはまだありません」に使うホスト名の集合 |
| 一般公開中のスライド(公開の新しい順、同じ時刻は URL の名前の順) | 当てる | 一覧と本数 |

- 1 つめが 0 行なら `null` で、経路は「まだありません」のページを出す。ページが出るかどうかは、見る人によらない(F45-AC15)。ブロックやミュートで一覧が 0 本になっても、ページは 200 で、本数は 0 になる。
- 「一般公開中」は、どちらも `publicTalks` の条件である: 公開の版が `ready`、運営が非表示にしておらず、作者が停止中でない(`notHidden`)、作者の `accounts` の行がある(F45-AC14)。
- `listListedEvents`(イベントの一覧)は、テストだけが使っていたので消した。F45 に、イベントの一覧は無い。

アプリの中のイベントへのリンクは、`eventPagePath(event.url)` で作る。`DeckEvent`、`ViewerEvent`、`CommunityLink`に `url`(`events.url`)を足した。

| 場所 | ファイル |
| --- | --- |
| viewer のイベントの行(F24-AC51)、イベントのポスターの名前(F24-AC54) | `src/share/viewer-events-frame.tsx` の `eventHref`、`src/share/viewer-recommendations-frame.tsx` |
| 1 本の管理の「このスライドが並ぶページ」(「発表したイベント」から改めた) | `src/decks/placed-pages-frame.tsx` |
| コミュニティのリンクのタブの見出しと「ほか n 本」 | `src/communities/community-page.tsx` |

`save(related_link)` の説明(`src/mcp/tools.ts`)は、イベントの URL を入れると、そのイベントのリンクのページ(`/link/` と、`https://` を除いた URL)にスライドが並ぶ、と書く(F23-AC53)。

## 見出しと頭

見出しは `headingOf`(`src/links/link-heading.ts`)が決める。順に、`events.name`、一般公開中のスライドのリンクのうち最初に保存された題名(`firstTitle`)、サイト名と URL(「connpass https://connpass.com/event/410635/」)である。言語によらない。サイト名は、connpass、Doorkeeper、Luma はサービス名、ほかはホスト名(`siteNameOf`)。URL は `events.url` である。

- `events.name` は、新しく書かない。`tieToEvent`(`src/links/store.ts`)から、最初の題名を `events.name` に書く文を外した。下書きのスライドの題名が見出しに出ないようにするためである(F45-AC10)。列とすでにある値は残し、最優先で見出しに出す(F45-AC11)。スキーマは変えていないので、1 つ前の版のコードは、そのまま動く(1 つ前の版が動いている間に足されたリンクは、`events.name` に題名を書く)。
- 最初の題名は、読む場所が 2 つある。ページは、`readEventPage` の 1 つめの問い合わせ(一般公開中のスライドのリンク、保存の古い順。`related_link_events.created_at`、同じ時刻は rowid の順)の行から、題名のある最初のものを取る。一覧(`listDeckEvents`、コミュニティのイベントのタブの `listTalkRows`)は、同じ条件を相関サブクエリにした `firstPublicTitle` を select に足す。2 つは同じ条件を別々に書いているので、`src/links/link-page.test.ts`、`src/share/viewer-events.test.ts` などの画面のテストで、両方の結果を確かめている。
- `headingOf` を使う場所: リンクのページ、viewer のイベントの行と「(見出し) のほかの発表」、1 本の管理の「このスライドが並ぶページ」、コミュニティのリンクのタブ。題名の無いイベントは、これまでの「connpass のイベント 410635」ではなく、サイト名と URL で出る。

元のページへのリンク先は `sourceOf` が決める(F45-AC42)。イベントは、connpass なら最初のリンクが書いたグループの URL(`sourceUrlOf`)、ほかは `events.url`。イベントでないリンク(`kind: 'link'`)は、最初のリンクの整えた URL である。リンクには `rel="noopener nofollow ugc"` と、確認の印(`data-link-check`、`aria-haspopup="dialog"`)を JSX で直接付け、本文の末尾に `linkCheckPrompt(lang)`(`src/share/link-check-prompt.tsx`)を置く。確認の画面は、そのページの BarefootJS 部品 `LinkCheckPrompt` が開く(F45-AC30)。

見出しの上の 1 行(`overHeading`。`src/links/link-page.tsx`)は、左に、コミュニティのロゴと名前(コミュニティのページへのリンク)を出す(F45-AC55)。入っていなければ、どちらも出さない。カバー画像は、このページに出さない。右には、「スライドを足す」(管理者とモデレーター。F45-AC58)と「リンク先を見る ↗」(F45-AC56)が並ぶ。作れるコミュニティがまだないときは、左に「コミュニティは、まだありません」、右に「コミュニティを作る」が出る(F45-AC57)。入らないときは、右のものが次の行に、左から並ぶ(CSS の折り返しだけで決まる)。

### 見出しとスライドの並び

- 見出しは、トップのポスターの名前と同じ仕組みで、ページの幅いっぱいになる(F45-AC52)。サーバーが `nameWidth`(`src/site/name-width.ts`)で字の幅を数え、`widthDigits` の属性で CSS(`.poster-name`。`src/site/poster-style.ts`)に渡す。ブラウザーでは測らないので、表示のあとで動かない。
- スライドは `SlideCard`(`components/SlideCard.tsx`)が、表紙と、話した人の名前と、「⋯」を出す(F45-AC53、F45-AC58)。何を出すかは `listedDeck`、`listedTalk`(`src/site/listed-slide.ts`)が決める。題名、行き先、表紙、色は、トップのポスターと同じ `shownDeck`、`shownTalk`(`src/site/shown-slide.ts`)から取るので、同じスライドは、どちらでも同じ色になる。表紙は、容量を減らした画像(`/covers/small/…`)である。
- 並べ方と 1 列の枚数は `src/site/slide-list-style.ts` にあり、トップの「あたらしいスライド」と共有する。画像を選ぶための幅(`sizes`)は `src/site/slide-list-shape.ts` にある。
- 題名の翻訳の案内([自動翻訳](../features/f50-auto-translation.md) の F50-AC147〜F50-AC150)は、見出しとスライドの間の余白に入る。案内があってもなくても、スライドは同じ高さから始まる。

### 名前を直す経路の撤去(F45-AC20)

次のものを消した。どの経路も、いまは 404 になる。

| 消したもの | 場所 |
| --- | --- |
| 運営の `POST /events/rename` と、運営のページの「イベント名を直す」のフォーム | `src/operator/routes.ts`、`src/operator/pages.ts` |
| 管理者の `POST /communities/:id/events/:event/rename` と、コミュニティの編集のページの「イベント名」の枠 | `src/communities/edit-shared-routes.ts`、`src/communities/edit-page.tsx` |
| `renameEvent`、`listEventAdmins`、`listRenamableEvents`、`src/events/event-rename.ts` | `src/events/`、`src/communities/` |
| ヘルプの記事「イベント名を直す」(`community/event-names`)と、ほかの記事の中の「イベント名の修正」 | `src/help/articles/community/` |

`events.named_by`、`events.named_at` の列は残る(書く経路は無い)。

## レビューを受けて決めた規則(2026-11-28)

Pullfrog のレビューの指摘(#738、#741、#745、#746、#751、#752)を受けて、仕様の「決めたこと」に 3 つの規則を足した(F45-AC37、F45-AC38。依頼者の確認待ち)。

### イベントの形の URL は、種類にかかわらずイベント(F45-AC37)

`kindedOf(kind, url)`(`src/links/link.ts`)は、URL が connpass、Doorkeeper、Luma のイベントの形なら、求められた種類にかかわらず、種類「イベント」とそのイベント(`EventRef`)を返す。関連リンクを足す入口(画面のフォーム、`save(related_link)`)と、種類を選び直す経路(`POST /my/slides/:deck/links/kinds`)は、どれも `kindedOf` を通るので、イベントの形の URL は、必ず `related_link_events` の行(イベントの鍵)を持つ。`kindChanges`(`src/links/kind-changes.ts`)は、イベントの形の URL に別の種類が選ばれても、変更に数えない(結びつきと、その保存時刻を変えない)。

- 理由: 種類「その他」の connpass の URL を集める鍵(`gather_key`。クエリを残す)で集めると、`https://connpass.com/event/7/?foo=1` の保存した鍵と、`/link/…` が引く鍵(クエリを除いたイベントの鍵)が食い違い、404 になった。先頭が 0 の番号(`event/007`)も同じである。Luma の配信との照合(`community_feed_events`)は `related_link_events` のあるリンクを起点にするので、種類「その他」の Luma の URL は、コミュニティに入らなかった。
- 保存の形: `related_links.kind` は 3 種類(`video`、`article`、`other`)で、種類「イベント」は `other` と `related_link_events` の行で表す。イベントの形の URL に「動画」「記事」「その他」を選んでも、保存と表示は「イベント」になる。
- ほかのサイトの URL は、これまでどおり、種類「イベント」を選んだときだけイベントで、種類を変えると外れる(F29-AC28)。
- `setLinkKind`、`addLink`(`src/links/store.ts`)は、渡された種類のとおりに書く。規則は、入口の `kindedOf` が守る。
- すでにある行: 規則の前に、イベントの形の URL を「イベント」以外の種類で保存した行は、`related_link_events` の行を持たない。migration は足していない(本番にそのような行があるかは、確かめていない。種類を選ぶ入口は、道具と、画面に出していない経路だけである)。その行は、種類を選び直すと(どの種類を選んでも)イベントに結びつく。結びつくまでは、下の F45-AC38 の読み方で、`gather_key` が同じイベントのリンク(クエリも先頭の 0 も無い書き方)があるときだけ、そのイベントのページに並ぶ。

### イベントのページに、同じ URL のほかの種類のリンクも並べる(F45-AC38)

`readEventPage` は、イベントに結びついたリンクのスライドに加えて、イベントでないリンク(`related_link_events` の行が無い)のうち、`gather_key` が、そのイベントの一般公開中のスライドのリンクのどれかと同じものを、同じ一覧に並べる。同じスライドは 1 本にまとめ、公開の新しい順に並べ直す。ブロック、ミュート、公開中の条件は、イベントのリンクと同じである(F45-AC14、F45-AC15)。

- ページを出すかどうか、見出し、元のページへのリンクは、これまでどおり、イベントに結びついたリンクだけで決める。下書きのスライドのイベントのリンクは、鍵の出どころに数えない。
- ほかのサイトの同じ URL を、1 人が道具で「イベント」に、別の人が「記事」などで足すと、`/link/…` はイベントを先に引く。これまでは、後者のスライドがどのページにも並ばなかった(#746、#752)。
- `www.` の有無だけが違う 2 つのイベントがあるとき、イベントでないリンク(集める鍵は `www.` を除く)は、両方のページに並ぶ。

## 画面の言葉

括りの名前としての「イベント」を、画面から外した。関連リンクの種類名「イベント」と、viewer の「発表したイベント」「イベントを見る」は変えていない。

### コミュニティのタブ

タブは「リンク n」「スライド n」「フォロワー n」(英語は Links、Slides、Followers。F30-AC67)。リンクのタブが空のときは「まだリンクはありません。」(No links yet.)を出す。1 件ごとの見出し、「スライド n 本」、横に送る枠(6 本までと「ほか n 本」)が出る(F30-AC68)。

- タブの URL は変えていない。リンクのタブは `/@ハンドル`、ほかは `/@ハンドル/slides`、`/@ハンドル/followers` で、タブをクエリで選ぶ URL は無い。
- コードの中のタブの名前は `'events'` から `'links'` に替えた(`COMMUNITY_TABS`、`CommunityTabView`)。読み出し(`readCommunityTalks` の `links`)と型(`CommunityLink`)も同じである。CSS のクラス(`community-event`)は、イベントの名前のまま残している。

### 1 本の管理の文と枠

`listShownLinks(db, deckId)`(`src/links/link-page-store.ts`)は、そのスライドの関連リンクのうち、リンクのページが出ているものを、リンクの id とイベントの番号で返す。イベントのリンクの条件は、そのイベントに一般公開中のスライドが 1 本以上あること(`readEventPage` と同じ `publicTalks`。見る人を当てない)。そのスライド自身が下書きでも、ほかのスライドでページが出ていれば、含まれる。イベントでないリンクの条件は、下の「イベントでないリンクのページ」に書いた。

関連リンクの行の下の文は、`linkPlacesOf`(`src/decks/links-frame.tsx`)が決める(F29-AC29)。

| 行 | 文 |
| --- | --- |
| イベントがコミュニティに入っている(`listDeckEvents` の `community`) | 「(コミュニティ名) のページに並びます。」 |
| コミュニティに入らず、`listShownLinks` に含まれる | 「リンクのページに並びます。」 |
| どちらでもない(ページの出ていないリンク、一般公開中のスライドの無いイベント) | 出さない |

- コミュニティは、これまでどおり `listEventCommunities` が決める。connpass などは、一般公開中のスライドのリンクのホスト名が紐づけ用リンクと合うこと、Luma は、カレンダーの配信にあることである。下書きだけが持つ connpass のリンクは、コミュニティに入らず、ページも出ないので、文が出ない。Luma のカレンダーにあるイベントは、一般公開中のスライドが無くても、コミュニティの文が出る。

「このスライドが並ぶページ」の枠(`src/decks/placed-pages-frame.tsx`。`src/decks/events-frame.ts` を移した)は、`listDeckEvents` のイベントのうち、`listShownLinks` に含まれるものを、関連リンクの順に 1 度ずつ並べる(F29-AC30)。イベントでないリンクのページも並べる(`placedPagesOf`)。見出し(`headingOf`)はリンクのページへのリンクで、コミュニティに入っていれば、その名前を添える。並ぶページが無いときは「並ぶページは、関連リンクから決まります。いまは、並ぶページがありません。」を出す。枠の名前(`data-deck-frame`、`id`)は `events` から `placed-pages` に替えた。

幅 375px ではみ出さないこと(F29-AC31)は、`src/links/link-page.browser.test.ts` が、長い名前のリンクを持つスライドの管理のページで確かめる。

ヘルプは、記事 `community/link-gathering`(同じリンクを添えたスライドを集めて見る。F45-AC22)を足し、イベントとコミュニティの記事の言葉を、リンクのページに合わせた(F30-AC72)。記事が「」で引く画面の言葉は、`src/help/screen-words.test.ts` がソースと照らす。

## イベントでないリンクのページ

経路(`src/routes/link/[...rest].get.ts`)は、F45-AC35 の順で読む(順は上の「経路」)。

1. `readEventPageOf(db, target, viewer)`: `eventKeysOf(target)` の鍵のイベントに、一般公開中のスライドがあれば、そのイベントのページ(`readEventPage`)。同じ URL をイベント以外の種類で添えたスライドも並ぶ(F45-AC38。上の「レビューを受けて決めた規則」)。
2. 無ければ、`readGatheredPage(db, target, viewer)`: `related_links.gather_key = target.gatherKey` で、`related_link_events` に行の無いリンクを引く。

ページを出すかは、純粋な `pageShown`(`src/links/link-heading.ts`)が決める。一般公開中のスライドが 1 本以上あり、かつ、イベントとして保存されている、URL がイベントの形である、コミュニティに入っている、作者が 2 人以上、のどれかである。

- `inCommunity` には、そのリンクのどれかがコミュニティに入っているかを渡す(下の「コミュニティへの所属」)。
- 本数と作者の数は、見る人を当てない問い合わせの行から数える(スライドの id と `decks.owner_user_id` の種類の数)。同じスライドが同じ鍵のリンクを 2 つ持っても(`t=30` と `t=60`)、1 本である。
- `pageShown` が false なら `null` で、経路は「まだありません」のページを出す。1 人だけの URL と、だれも入れていない URL は、本文も同じになる(F45-AC2)。
- 一覧だけに、見る人のミュートとブロックを当てる。0 本になっても、ページは 200 である(F45-AC15)。
- 「一般公開中」の条件は、イベントと同じ結合(`openDeck`、`readyVersion`)を使う(F45-AC14)。
- connpass などの URL は、種類にかかわらずイベントに結びつくので(F45-AC37)、この枝に来るのは、規則の前に保存された、`related_link_events` に行の無いリンクだけである。URL がイベントの形なので、1 人でもページが出る(F45-AC3)。

ページの中身は、イベントと同じ `linkPageBody` で作る。

| 項目 | イベントでないリンク |
| --- | --- |
| 見出し | 一般公開中のスライドのリンクのうち、最初に保存された題名。無ければ、ホスト名と集める鍵(「example.com https://example.com/post」) |
| 元のページへのリンク | 一般公開中のスライドのリンクのうち、最初に保存されたものの `sanitized_url`(`sourceOf` の `kind: 'link'`)。`sanitized_url` が NULL の行なら、集める鍵 |
| コミュニティのロゴと名前 | コミュニティに入っていれば出す(F45-AC55) |
| 「コミュニティは、まだありません」と「コミュニティを作る」 | 出さない(ホスト名の集合を空で返す。F45-AC57 は、イベントの形のリンクだけ) |

### ページの出ているリンク(`listShownLinks`)

`listShownLinks(db, deckId)` は、そのスライドの関連リンクのうち、スライドがどこかのリンクのページに並ぶものを、そのページの path(`path`)と一緒に返す。

| リンク | 並ぶページ(`path`) | 条件 |
| --- | --- | --- |
| イベントのリンク | `eventPagePath(events.url)` | そのイベントに、一般公開中のスライドのリンクがある |
| イベントでないリンクで、`gather_key` の同じイベントのリンクが一般公開中のスライドにある | そのイベントのページ(2 つあれば、番号の小さいほう) | 上と同じ。`readEventPage` が、このリンクのスライドも並べる(F45-AC38) |
| そのほかのイベントでないリンク | `/link/<正規の形>` | その `gather_key` で `pageShown` が true |

- 問い合わせは、そのスライドのリンクの読み出しのほかに、イベントの分が 1 回、イベントでないリンクの分が 1 回で、リンクの数によらない(`src/cost/per-use.test.ts`)。viewer は、これに加えて、ページの出るイベントでないリンクがあるときだけ、コミュニティの分を 1〜2 回問い合わせる(下の `listLinkCommunities`。ホスト名とリポジトリの URL の両方が紐づけ用リンクに合わなければ 1 回で終わる。ホストとリポジトリは、1 回の問い合わせ(UNION ALL)で引く)。この回数も、リンクの数によらない。イベントでないリンクの分は、`gather_key IN (…)` を、鍵とイベントで `GROUP BY` し、イベントの行(イベントの番号と URL)と、イベントでないリンクの行(本数と作者の数)を、1 回で取る。
- 保存された鍵のうち、`linkTargetOf(鍵).gatherKey` が鍵と同じでないものは、鍵のページには数えない。`/link/…` の path から、その鍵に戻れないからである。ページへ進むリンクが 404 を指さないようにしている。
- 「ページあり」と、そのページに自分のスライドが載ることは、一致する。これまでは、同じ URL をほかの人が種類「イベント」にしていると、イベントでないリンクは、スライドの並ばないイベントのページへ案内されていた(#746)。
- viewer(`readViewerParts`、`src/share/viewer-parts-store.ts`)は、この結果の `path` を `pagePath` に付ける。`viewerLinksFrame` は、その行に、外へのリンクとは別の `<a class="related-link-page">`「このリンクを添えたスライド」(Slides with this link)を添える(F45-AC44)。イベントのリンクにも付く。ただし、コミュニティに属するリンクは、この 2 つの代わりに、1 つのカード(`<a class="related-link-card">`。コミュニティのロゴ、名前、リンクの題名)になり、行き先はそのページだけである(F45-AC45〜F45-AC47)。属するコミュニティは、`readViewerParts` が付ける(`ViewerLink.community`。`pagePath` のあるリンクだけ)。イベントのリンクは、すでに読んでいるイベントのコミュニティ、ほかのリンクは、ホスト名かリポジトリの紐づけ(`listLinkCommunities`。ページの出るイベントでないリンクがあるときだけ、1〜2 回の問い合わせ)から決める(`communityOfLink`)。正規の形が HTML に出るのは、この href だけである(F27-AC89)。外部の閲覧ページにも、同じカードを出す(F45-AC49〜F45-AC51)。作者が登録した外部のスライド(`src/external-slides/viewer-routes.ts`)は、関連リンクに `listLinksWithCommunities` で同じコミュニティを付ける。コミュニティが足した外部資料(`/view/…`。`src/routes/view/*.get.ts`)は、「関連リンク」の回のページへのリンクごとに `readLinkCard`(`src/links/link-card-store.ts`)を読み、そのページの所属コミュニティと見出し(`headingOf`)でカードにする。所属が分からないページへのリンクは、これまでどおりの URL のリンクである。`readLinkCard` は、`/link/…` のページを読むので軽くない(1 つにつき 10 回ほどの問い合わせで、ページの全員の発表も読む)。そのため、カードにするのは先頭の 10 件(`MAX_MEETING_CARDS`)までで、残りと、読めなかったページは、これまでどおりのリンクである(F45-AC50)。題名のないページのカードは、サイト名を出す(`siteNameOf`)。
- 1 本の管理の行の下の文(`linkPlacesOf`)は、イベントでないリンクにも「リンクのページに並びます。」を出す。「このスライドが並ぶページ」の枠は、`placedPagesOf`(`src/decks/placed-pages-frame.tsx`)が、関連リンクの順に、`path` ごとに 1 度ずつ並べる。イベントでないリンクの見出しは、そのスライド自身のリンクの題名、無ければホスト名と鍵である。ページの見出し(イベント名、または最初に保存された題名)とは、違うことがある。

### connpass の番号の先頭の 0

種類をイベント以外にした connpass の URL `https://connpass.com/event/007/` は、保存される集める鍵が `https://connpass.com/event/007` で、`/link/` の側は、イベントの鍵にそろえた `connpass.com/event/7` になる。2 つは合わないので、集める鍵では集まらなかった(#745 と同じ原因)。2026-11-28 から、イベントの形の URL は、種類にかかわらずイベントの鍵で集めるので(F45-AC37)、新しく足すリンクでは起きない。規則の前に保存された行は、種類を選び直すまで、集まらないままである(同じ書き方 `event/007` のイベントのリンクが、一般公開中のスライドにあるときだけ、そのイベントのページに並ぶ)。

## コミュニティへの所属

コミュニティに入るリンクを、イベントの関連リンクから、種類を問わない関連リンクに広げた(F30-AC65)。保存はせず、読むときに照らすので、紐づけ用リンクを足す、外すと、すぐに変わる(F30-AC66)。

| リンク | コミュニティに入る条件 |
| --- | --- |
| イベントのリンク(`related_link_events` に行がある) | これまでどおり、そのイベントが入っていること(`inCommunity`)。一般公開中のスライドのリンクのどれかの `related_link_events.host` が `community_links.host` と同じか、Luma のカレンダーの配信(`community_feed_events`)にある |
| ほかのリンク | そのリンクの `related_links.link_host` が `community_links.host` と同じ。または `related_links.repo_url` が `community_repo_links.url` と同じ(GitHub のリポジトリ。F30-AC89) |

リポジトリの規則は、集める鍵(F45-AC23)とは別である。集める鍵は書かれた URL ごとに別のページと「リンク」のタブの項目を作るので、書き方違いの 1 つのリポジトリの関連リンクは、コミュニティには入っても、別の項目になる。`.git`、`/tree`、`/issues`、ポート付きの形の関連リンクは、コミュニティに入らない。イベントの形のリンクも、リポジトリで入る(`inCommunity`)。詳しくは [コミュニティの実装設計](f30-communities.md#github-のリポジトリ)に書いた。

- 条件は `src/communities/store.ts` の 1 つの SQL(`linksIn`)にあり、リンクの id の条件 `linkInCommunity(communityId, linkId)` と、スライドの id の条件 `deckInCommunity(communityId, deckId)` が、それを使う。スライドは、入っているリンクを 1 つでも持てば入る。
- `link_host` は書かれたとおりのホスト名なので、`www.example.com` は `example.com` のコミュニティに入らない。サブドメインも入らない。大文字のホスト名、ポート、末尾の `.` は、`linkHostOf` が保存のときにそろえているので、入る(`https://EXAMPLE.com:8443/a` は `example.com`)。`link_host` が NULL の行は、どのコミュニティにも入らない。
- グループ名の無い `https://connpass.com/event/<番号>/` は、種類がイベントでもほかでも、入らない(F30-AC16)。`connpass.com` を紐づけ用リンクにできないためである(F30-AC83)。
- イベントでないリンクは、リンクごとに照らす。イベントは、イベントごとである(グループ名の無い URL のリンクも、ほかのスライドがグループ名つきで同じイベントを入れていれば入る)。そのため、`https://example.com/post` と `https://www.example.com/post` を別々のスライドが持つとき、2 本は同じリンクのページに並ぶが、コミュニティの「スライド」のタブに出るのは、前者だけである。
- 一般公開中かどうかは、この条件に入れていない。使う側の一覧が、それぞれ絞る。

`deckInCommunity` を使う場所は次のとおり。どれも、`related_link_events` と `related_links` の結合を、`decks` へのこの条件に替えた。

| 場所 | ファイル |
| --- | --- |
| コミュニティの「スライド」のタブとその数 | `src/communities/page-store.ts` の `listTalkRows` |
| プロフィールのコミュニティのタブの最近のスライド(F31-AC8) | `src/profile/communities-store.ts` |
| お知らせ | `src/notifications/store.ts` |

コミュニティのページは、D1 の問い合わせの数を増やさないように(`src/cost/per-use.test.ts`、[規模と費用](scale-cost.md))、「リンク」のタブと「スライド」のタブを 1 つの問い合わせ(`listTalkRows`)で読む。スライドと、コミュニティに入ったそのスライドのリンクの組を読む(下の「コミュニティの「リンク」のタブ」)。

`inCommunity`(イベントの条件)を使い続けるのは、viewer の「(コミュニティ名) のほかのイベントの発表」(`src/share/viewer-talks-store.ts`)である。イベントの形のリンクだけを対象にしたままである(F24-AC55)。

### リンクのページ

`readGatheredPage` は、一般公開中のスライドのリンク(見る人を当てない)の `link_host` の集合と `repo_url` の集合を `findLinkCommunity` に渡す。そのホスト名のどれか、またはそのリポジトリのどれかを持つコミュニティのうち(ホスト名で当たるものを先にする)、紐づけ用リンクを最初に足したものが返り、あれば `pageShown` の `inCommunity` が true になる。1 人のスライドだけでも、ページが出る(F45-AC4)。見出しの上の行に、そのコミュニティが出る(F45-AC55)。`LinkPage` に `community` を足し、イベントのページも、`readEventPage` が `listEventCommunities` で引いたものを同じ項目で返す。

`listShownLinks` は、イベントでないリンクの問い合わせ(`gather_key` ごとの集計)に、「その鍵の一般公開中のスライドのリンクのどれかの `link_host` を、コミュニティが持つか」を足した。問い合わせの数は変わらない。1 本の管理の文にコミュニティの名前を出すことは、下の「1 本の管理の文と枠のコミュニティ名」に書いた。

### お知らせ

`notifyCommunityPublished` の引数を、イベントの鍵(`eventKey`)から、関連リンクの id(`linkId`)に替えた。`linkId` を渡すと、そのリンクでスライドが入るコミュニティ(`linkInCommunity`)だけを対象にし、初めて一般公開してから `COMMUNITY_NOTICE_WINDOW_SECONDS` 以内のスライドに限る(F20-AC21)。渡さないとき(初めての一般公開。F20-AC20)は、スライドが入っているコミュニティすべてである。届かない相手、重複の防ぎ方、添えるコミュニティの名前は変えていない。

- リンクの追加(`POST /my/slides/:deck/links`、MCP の `save(related_link)`)は、種類を問わず呼ぶ。id は、呼ぶ側が作って `addLink` に渡す(`linkId`)。
- 種類の変更(`POST /my/slides/:deck/links/kinds`)は、これまでどおり、イベントに変えたときだけ呼ぶ。イベントでない種類への変更で、スライドが新しくコミュニティに入ることは無いからである(イベントでないリンクは、種類によらずホスト名で照らす。イベントからほかの種類に変えたリンクのホスト名が合うなら、一般公開中のスライドでは、そのイベントがすでに入っている)。呼ぶと、あとからフォローした人に、何も変わっていないのに届く。
- Luma の配信の前倒し(`readCalendarsForEventSoon`)は、イベントのリンクだけである。

### 計画、依頼との違い

- 計画は、イベントでないリンクの条件を「`gather_key` の同じリンクのどれかが一般公開中のスライドにあり、`link_host` が合うこと」としていた。実装は、スライドの所属をリンクごとの `link_host` だけで決め、「どれか」で決めるのは、リンクのページの所属だけにした(`www.` を同じとみなさない、という決定に合わせた)。
- 種類の変更でお知らせを呼ぶのは、イベントに変えたときだけのままにした(上の理由)。

## コミュニティの「リンク」のタブ

「リンク」のタブに、イベントでないリンクも並べた(F30-AC68)。1 件は、リンクのページの単位である。

`listTalkRows`(`src/communities/page-store.ts`)は、1 つの問い合わせで、一般公開中のスライドと、そのスライド自身のリンクのうちコミュニティに入ったもの(`linkInCommunity`)の組を読む。イベントのリンクには `related_link_events`、`events` を LEFT JOIN で添え、ほかのリンクは `related_links.gather_key` を読む。コミュニティのページを開くときの D1 の問い合わせは 5 回のままである(`src/cost/per-use.test.ts`)。

`readCommunityTalks` は、その行から 2 つの一覧を作る。

| 一覧 | 作り方 |
| --- | --- |
| `links`(「リンク」のタブ) | イベントのリンクはイベントの番号で、ほかのリンクは `gather_key` でまとめる。まとまりの中で、スライドは 1 度だけ数える |
| `slides`(「スライド」のタブ) | すべての行から、重ならないスライド |

- 並びは、最初に一般公開されたスライドの公開日時の新しい順。同じ時刻は、イベントが先で、番号の大きい順、次にイベントでないリンクが、鍵の文字の順である。行の届く順によらない。
- イベントでないリンクの見出しは、リンクのページと同じ決め方である。その鍵の、一般公開中のスライドのリンク(コミュニティの外のものも含む。見る人を当てない)のうち、最初に保存された題名(`firstGatheredTitle`、`src/links/link-page-store.ts`)。無ければ、ホスト名と鍵。リンク先は `linkPagePath(鍵)`。
- 並ぶのは、コミュニティに入ったリンクを持つスライドだけである。`https://example.com/post` と `https://www.example.com/post` を別々のスライドが持つとき、リンクのページには 2 本が並ぶが、`example.com` のコミュニティのタブの「スライド n 本」と枠には、前者だけが出る。
- 作者が 1 人でも並ぶ(F45-AC4)。見る人のミュート、ブロックで 0 本になったリンクは、一覧と数から外れる(F30-AC38、F32-AC22)。
- `gather_key` が NULL のリンクと、鍵から `/link/…` の path に戻れないリンク(上の「connpass の番号の先頭の 0」)は、タブに出さない。スライドのタブには出る。
- 種類をイベント以外にした connpass などの URL のリンクは、同じ URL のイベントとは別の 1 件になる(リンク先は同じ `/link/…`)。
- 横に送る枠の `id` は、`community-event-<イベントの番号>` から、並びの順の `community-link-<n>` に替えた。

### 1 本の管理の文と枠のコミュニティ名

`listShownLinks` は、ページの出ているリンクごとに、`community`(コミュニティの名前)を返す。イベントでないリンクは、そのリンク自身の `link_host` を持つコミュニティのうち、紐づけ用リンクを最初に足したものである(そのスライドのリンクの読み出しに、列を 1 つ足した。問い合わせの数は変わらない)。イベントのリンクは `null` で、これまでどおり `listDeckEvents` の `community` を使う。

| 行 | 文 |
| --- | --- |
| イベントがコミュニティに入っている | 「(コミュニティ名) のページに並びます。」 |
| イベントでないリンクで、ページが出ていて、`link_host` をコミュニティが持つ | 「(コミュニティ名) のページに並びます。」 |
| ほかの、ページの出ているリンク | 「リンクのページに並びます。」 |
| ページの出ていないリンク | 出さない |

- `linkPlacesOf` と `placedPagesOf` が、この `community` を使う。「このスライドが並ぶページ」の枠も、イベントでないリンクにコミュニティの名前を添える(F29-AC30)。
- 下書きだけが持つリンクは、ホスト名が合っても、ページが出ていないので、文が出ない。ほかの一般公開中のスライドでページが出ていれば、下書きにも出る(イベントと同じ)。
- `www.example.com` で書いたリンクは、`example.com` のコミュニティに入らないので、ページの頭にそのコミュニティが出ていても、文は「リンクのページに並びます。」である。

### コミュニティの削除(F30-AC71)

コミュニティを削除すると、紐づけ用リンクが無くなるので、コミュニティに入ったことだけでページが出ていたリンク(1 人のスライドだけの、イベントでないリンク)は、「まだありません」のページになる。イベントの形のリンクは、1 本でもページが出続ける(F45-AC3)。`src/communities/admins.test.ts` の F30-AC71 のテストが確かめる。

## 言語

`/link/…` のクエリは、`lang` を含めて、すべてリンク先の URL のものとして読む(F45-AC33)。`src/site/lang.ts` は、path が `/link/` で始まるとき、クエリを読まない検出(cookie、`Accept-Language` の順)を使い、cookie を書かない。[画面の言語](i18n.md)にも書いた。

フッターの切り替えは `/link?to=<正規の path>&lang=…` を経由して戻る(F45-AC34)。

- サーバーは、`servicePage` に渡すフッターの URL を `/link?to=…` にする。`langHref` と `SiteFooter`(`components/SiteFooter.tsx`)は変えていない。
- `public/share.js` は、フッターの切り替えを押したとき、行き先を「いま開いているページに `lang` を付けたもの」に書き換える。`/link/…` では、これが `lang` をリンク先のクエリに足してしまう(別の URL のページになる)ので、`/link?to=<いまの path とクエリ>&lang=…` に書き換える。
- `GET /link` は、言語の middleware が `?lang=` を cookie に書いたあと、`to` を `/link/` の後ろとして `parseLinkPath` で読み、その正規の path へ 302 で戻す。`to` が `/link/` で始まらない、または読めなければ、共通の 404。転送先は必ず `/link/<ホスト名>` で始まるので、ほかのサイトへは転送されない(`//evil.example`、`/link/../…`、`\\` は 404 か、このサイトの `/link/evil.example/…` になる)。
- Hono では `/link/*` が `/link` にも当たるので、`/link` を先に登録している。

## Hono での届き方(確かめた結果)

2026-11-27 に、Hono 4 の `app.request()` で `/link/*` の経路を作り、`c.req.path` と、`new URL(c.req.url)` の `pathname`、`search` を見た(Node.js 22。workerd と本番の Cloudflare では、この PR では確かめていない)。

| 送った path | `pathname` | `search` | `c.req.path` |
| --- | --- | --- |
| `/link/https://example.com/a?b=1&lang=en` | `/link/https://example.com/a` | `?b=1&lang=en` | `pathname` と同じ |
| `/link/example.com//a` | `/link/example.com//a` | 空 | `pathname` と同じ |
| `/link/https%3A%2F%2Fexample.com%2Fa%3Fb%3D1` | 送ったとおり | 空 | `pathname` と同じ |
| `/link/example.com/a%2Fb?x=%E3%81%82` | `/link/example.com/a%2Fb` | `?x=%E3%81%82` | `pathname` と同じ |
| `/link/example.com/%E3%81%82` | 送ったとおり | 空 | `/link/example.com/あ`(復号される) |
| `/link/EXAMPLE.com/A%41?` | `/link/EXAMPLE.com/A%41` | 空 | `/link/EXAMPLE.com/AA`(復号される) |
| `/link/example.com/a/../b` | `/link/example.com/b` | 空 | `pathname` と同じ |
| `/link/example.com/a#frag` | `/link/example.com/a` | 空 | `pathname` と同じ |

- `//`、`%2F`、`%3A`、クエリは、書かれたとおりに届く。`c.req.path` は `%E3%81%82` や `%41` を復号するので、経路は `pathname` と `search` から `rest` を作る。
- `..` と `#` は、リクエストを作る側(`Request` の URL の解析)が、送る前に畳む。サーバーには届かない。
- `/link/*` は、後ろの無い `/link` にも当たる(`/link/*` を先に登録すると、`/link` もそのハンドラーに届いた)。そのため、`GET /link` を先に登録した。`/link/` は、空の `rest` として届く。

### ローカルの workerd とブラウザーでの届き方

2026-11-27 に、ローカルの開発サーバー(workerd)へ `curl --path-as-is` で送り、`/link/https://connpass.com/event/410635/?utm_source=x`、`/link/https:/connpass.com/…`、`/link/https%3A%2F%2Fconnpass.com%2F…` の 3 通りが、どれも `Location: /link/connpass.com/event/410635` の 301 になることを確かめた。Chromium は、アドレスに書いた `//` を、そのまま送った(`src/links/link-page.browser.test.ts`)。本番の Cloudflare が `//` をまとめるかは、確かめていない。まとめられても、`https:/` の形として読める。

## PR の積み方

12 本を、前の PR のブランチを base にして積んだ。計画の 10 本のうち、link2 と link7 を 2 本に分けた。

| PR | 中身 |
| --- | --- |
| link1 #738 | この文書、`gatheredWithout`、純粋な `gather.ts`、`link-address.ts` |
| link2 #739 | `/link/` のクエリを読まない言語の検出、`GET /link`、検索に載せる条件、イベントを引く鍵の候補 |
| link2b #740 | `/link/*` の経路(イベントだけ)、「まだありません」のページ、フッターの言語の切り替え |
| link3 #741 | `/events/:id` の 301、アプリの中のリンク先、見る人によらない判定、テストの移動(`src/links/link-page.test.ts`) |
| link4 #742 | 見出しと頭、元のページへのリンクの確認の画面、名前を直す経路の撤去、幅 375px のテスト(`src/links/link-page.browser.test.ts`) |
| link5 #743 | コミュニティのタブ「リンク」、1 本の管理の文と枠 |
| link6 #744 | 列の追加と埋め戻し(migration 0071)、`addLink` が 2 つの列を書く |
| link7 #745 | ページを出す条件(`pageShown`)、イベントでないリンクのページ |
| link7b #746 | viewer の行からのリンク、1 本の管理の文と枠をイベントでないリンクに広げる |
| link8 #751 | コミュニティへの所属を種類を問わないリンクに広げる、お知らせ、フォローの新着、イベントでないリンクのページの頭 |
| link9 #752 | コミュニティの「リンク」のタブにイベントでないリンクを並べる、1 本の管理の文と枠にコミュニティ名を出す |
| link10 | ヘルプの記事、テスト名の条件の ID の付け替え、ほかの設計の文書の書き直し |

コミュニティの掲載行と同じ資料を作者が登録しているときは、その登録を回の一覧とページ成立の判定に使う。公開中は作者の正規 URL にリンクするカードをスライドの並びに入れ、同じスライドの関連リンクがあっても1件にまとめる。公開停止・削除などの扱いは[作者が登録する外部スライドの設計](f47-author-external-slides.md#コミュニティに掲載された資料)を参照。
