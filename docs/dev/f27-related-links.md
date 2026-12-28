# 関連リンクの実装設計

[関連リンクを紐付ける](../features/f27-related-links.md)の設計。作者がスライドに足した録画やブログのリンクを、viewer の題名の下に並べる。題名は任意で、入れなければサイト名を出す。リンク先へは問い合わせない。リンクを引用として数えない。

作者が登録した外部のスライドも、管理ページと MCP の両方から関連リンクを編集できる。資料の配信元は登録時に関連リンクにも入る。そのリンクを外しても、スライドの共有 URL と配信元は変わらない。

## ファイルの分担

| ファイル | 層 | 役割 |
| --- | --- | --- |
| `src/links/link.ts` | 純粋 | 種類、上限、URL と題名の検査(`parseLinkInput`。URL は `src/share/https-url.ts` の `parseHttpsUrl` で、プロフィールのリンクと共有する)、サイト名(`siteNameOf`)、画面に戻すときの理由の解析 |
| `src/links/kind-hosts.ts` | 純粋(データ) | 動画と記事のホスト名の一覧。足すときは 1 行足す |
| `src/links/kind.ts` | 純粋 | URL から種類を決める(`kindOfUrl`)。ホスト名と、その下のサブドメインで比べる |
| `src/links/url-rules.ts` | 純粋(データ) | 正規化の規則。除く追跡用のクエリ(`TRACKING_QUERY`)と、サイトごとの規則(`SITE_RULES`)。サイトを足すときは 1 項目足す |
| `src/links/normalize.ts` | 純粋 | すでにあるかを比べる形(`normalizedUrlOf`)を、保存する `href` から作る |
| `src/links/sanitize.ts` | 純粋 | リンク先と確認の画面に使う、整えた URL(`sanitizedUrlOf`)を作る。記事の中のリンクも使う |
| `src/links/link-parts.tsx` | 純粋 | 種類の名前(日本語と英語)と、種類のアイコン |
| `src/links/store.ts` | store | 一覧、追加、外す。上限と持ち主の確認は SQL に含める |
| `src/decks/links-frame.tsx` | 純粋(HTML の部品) | スライドの編集の「関連リンク」の行 |
| `src/share/viewer-links-frame.tsx` | 純粋(HTML の部品) | viewer の「関連リンク」の節 |
| `components/LinkCheckPrompt.tsx`・`src/share/link-check-client.ts` | ブラウザー | 出典の URL を確認するダイアログ、通常リンクの遷移、取り消し・フォーカスの復帰 |
| `src/share/link-check.ts` | 純粋(HTML の部品) | リンクに付ける印(`data-link-check`)。記事の中のリンクも使う |
| `src/routes/my/slides/[deck]/links/index.post.ts`、`src/routes/my/slides/[deck]/links/[link]/delete.post.ts` | routes | `POST /my/slides/:deck/links`、`POST /my/slides/:deck/links/:link/delete` |

## 表

`related_links`(migration 0039)は、スライド(`deck_id`)に属する。版には属さないので、版を差し替えても残る(F27-AC14)。

| 列 | 内容 |
| --- | --- |
| `id` | リンクの鍵(UUID)。「外す」が指す |
| `deck_id` | スライド。`decks` を参照する |
| `kind` | `video`、`article`、`other`。CHECK で縛る。足すときに URL から決める(F27-AC87)。表の形は変えていない |
| `url` | `https:` の URL を、URL として読んだ形(`URL.href`)。入れたとおりの URL として扱い、記録として残す。どのページにも出さない(F27-AC89)。migration 0051 より前の行は、入れたとおりの文字を持たないので、この値を入れたとおりの URL としても扱う |
| `normalized_url` | すでにあるかを比べる形(下の「正規化した形」)。migration 0051 で足した。NULL を許すのは、それより前の版の Worker が、この列を書かずに足せるようにするため |
| `sanitized_url` | 整えた URL(下の「整えた URL」)。viewer の href と、サイト名に使う。migration 0052 で足した。NULL の行(それより前の版の Worker が足したもの)は、読むときに `url` から作る |
| `gather_key`、`link_host` | リンクのページに集める鍵と、URL に書かれたホスト名。migration 0071 で足した。[リンクによる集約の実装設計](f45-link-gathering.md#データ)に書く |
| `title` | 題名。作者が入れた 1〜100 文字(CHECK)。入れなかったときは NULL(migration 0045 で NOT NULL を外した)。画面は NULL のとき、サイト名だけを出す |
| `position` | 足すたびに最大値 + 1。外しても詰めず、再利用しない。並びは `position` の昇順 |
| `created_at` | 足した時刻 |

`(deck_id, position)` は一意。並べ替えは作らない(D-52)。

## 足す

`addLink` は、持ち主の確認、スライドの存在、正規化した形が同じリンクがないこと、10 件の上限を、1 つの `INSERT ... SELECT ... WHERE` に含める。事前に件数や重複を確かめてから足すと、同時の追加が上限を超え、同じ URL が 2 件入りうるためである(`src/links/links.test.ts` に同時の追加のテストがある)。0 行しか入らなかったときは、スライドが自分のもので生きているかを引き直して `missing`(ほかの人のもの、無い、削除済み)を分け、次に同じ形のリンクがあるかを引いて `duplicate`(すでにある)と `full`(上限)を分ける。`missing` は、スライドが無いときと同じ 404 で答え、重複かどうかも伝えない(F27-AC13)。上限に達していても、重複なら `duplicate` を返す(F27-AC49)。

「外す」も、リンクの鍵とスライドと持ち主を 1 つの `DELETE` の条件にする。

## URL と題名の検査

境界(routes)で `parseLinkInput` を 1 度だけ通し、store には解析済みの値を渡す。

- URL は、前後の空白を除いたうえで、空白と制御文字を含むものを断る。URL の解析は、途中の tab や改行を黙って取り除くので、解析の前に見る。
- 2,000 文字を超えるもの、`new URL` が解析できないもの、`https:` 以外(`http:`、`javascript:`、`data:`、`//host`、スキームの無いもの)、利用者名やパスワードを含むものを断る。保存するのは `URL.href` の正規の綴りである。
- 題名は任意。前後の空白を除いて空なら、題名なし(`title: null`)にする。入力があるときは、1〜100 文字(コードポイントで数える。絵文字は 1 文字)。制御文字(改行、C1 を含む。`\p{Cc}`)、書式文字(ゼロ幅スペース、左右の向きの印と上書き。`\p{Cf}`)、行と段落の区切り(U+2028、U+2029)は断る(`title_invalid`)。そのうえで、見える文字が 1 つもない題名(空白、全角の空白、U+3164 や U+2800 のような空白に見える文字だけ)は、断る(`title_missing`。入力が空なのとは別で、空は断らない)。
- 断った理由は、`?links=<理由>` として管理のページへ戻して、枠の上に 1 文で出す(`role="alert"`)。入力した値は戻さない。

## 種類

足すとき、作者には選ばせず、URL から決める(F27-AC86、F27-AC87)。`parseLinkInput` が、`kind` が省かれたとき(無い、`null`、空)に `kindOfUrl` を呼ぶ。MCP の道具は `kind` を省いてよく、指定があればそれを使う(F27-AC36)。指定が 3 つのどれでもなければ断る(`kind`)。

- 一覧(`src/links/kind-hosts.ts`)は、動画と記事のホスト名だけ。一覧のホストと、その下のサブドメインに当たれば、その種類。当たらなければ「その他」。`speakerdeck.com` のように、一覧にないものは「その他」で足りるので、書かない。
- 比べるのは `new URL(...).hostname`(小文字、国際化ドメイン名は punycode)。そのため、見た目が似た別のドメイン(キリル文字の `у` を使った `уoutube.com` など)は一覧と一致せず、「その他」になる。末尾の `notyoutube.com` や `youtube.com.example` も一致しない(`.` で区切って、ホスト名の終わりと比べる)。パスや問い合わせの文字列に一覧の名前があっても、見ない。
- 推定は、足すときの 1 回だけ。保存した後の種類は、一覧を変えても動かない。

## サイト名

URL のホスト名を、`URL.hostname` のまま出す。国際化ドメイン名は、`xn--` で始まる ASCII の綴り(punycode)になる。

- ASCII の表記で出す(2026-11-25 に依頼者が決めた。それまでは暫定の判断だった)。理由は、見た目が似た別のドメインを本物に見せる偽装(ホモグラフ)を、読者に見えるサイト名で許さないためである。日本語のドメインは読みにくくなる。
- `www.` は取り除かない。

## 同じ URL

- 1 本のスライドに、正規化した形が同じ URL を 2 件足すことを断る(2026-11-25 に依頼者が決めた。F27-AC44〜F27-AC49、F23-AC39、F23-AC40)。比べるのは store の `INSERT` の条件で、`parseLinkInput` ではない(上の「足す」)。ブラウザは `?links=duplicate` で戻して「すでに足してあります。」を出し、MCP は `link_duplicate` を返す。題名が違っても、同じ URL なら断る。ほかのスライドの関連リンクとは比べない。同じ日に、href に使う URL を整える(追跡用のクエリと Luma の `tk` を除く)ことと、押したときの確認の画面も決めた(F27-AC50、F27-AC52〜F27-AC61)。入れたとおり・整えた・正規化した、の 3 つの形を持つ。

### 正規化した形

`normalizedUrlOf` は、`parseHttpsUrl` が返した `href` から、比べるための文字列を作る。画面にも href にも使わない。規則は仕様の「決めたこと」の表と F27-AC62〜F27-AC82 で、データは `src/links/url-rules.ts` に置く。

1. 共通: ホスト名の末尾の `.` と、先頭の `www.` を 1 つ除く(scheme・ホスト名の大文字小文字と既定の port は、URL の解析がすでにそろえている)。`#` から後ろを除く。path の末尾の `/` を除き、残らなければ `/` にする。
2. クエリは、`&` で区切った `name=value` の文字の並びのまま扱う(`%` の形を解かない)。空の部分は除く。名前が追跡用(`utm_` で始まる、または `TRACKING_QUERY` の名前)のもの、サイトの `hrefDroppedQuery`(Luma の `tk`、Medium の `source`)と `comparedWithout`(YouTube の `si`、`feature`、`pp`)を除く。
3. サイトの規則(`SITE_RULES` の `page`)で、ホストと path を書き換える。connpass はイベントの path のときホストを `connpass.com` に、Luma はホストを `luma.com` にして path を小文字に、YouTube の動画は `youtube.com/watch?v=<ID>` に、ニコニコ動画は `nicovideo.jp/watch/<ID>` に、Vimeo は `vimeo.com/<ID>` と hash の `h` に、Twitch は `twitch.tv` に、Loom の `embed` は `share` にする。Speaker Deck の資料(`/<ユーザー>/<資料>`。`/player/…` と `/c/…` を除く)と Docswell の資料(`/s/<ユーザー>/<ID>-<名前>`)は、クエリをすべて除く。
4. クエリを名前の順に並べる(コードの単位で比べる)。同じ名前の部分は、書いた順を残す。同じ名前の値の順に意味のあるサイトがあるためである。

### いまある行と、規則を変えるとき

足すときは、store(`addLink`)が `normalizedUrlOf` で作って書く。migration 0051 より前からある行は、migration の中で、同じ規則を SQL で書いて、`url` から作る(仕様の「決めたこと」、2026-11-25)。`src/db/related-link-normalized-migration.test.ts` が、仕様の例の組と、ホスト・path・クエリの組み合わせ(およそ 900 の URL)で、SQL と `normalizedUrlOf` の結果が同じであることを確かめる。

- 規則を変えたときは、`url-rules.ts` と同時に、`normalized_url` を作り直す migration を足す(0051 は変えない)。そのテストも、同じ比べ方で書く。
- Speaker Deck と Docswell の資料のクエリを除く規則(F27-AC91、F27-AC92)は、migration 0085 が、`related_links` の `normalized_url`・`gather_key`、`external_slides` の `normalized_url`、`external_talks` の `normalized_url`・`gather_key` を作り直す。保存した形のホスト名と path が資料のページなら、`?` から後ろを除く。値を書き換えるだけで、列と行は消さない。作り直した形が一意の索引で別の行と重なると、migration 全体が止まる。`src/db/document-query-migration.test.ts` が、SQL と `normalizedUrlOf`・`gatherKeyOf` の結果が同じことと、重なると止まることを確かめる。
- migration の適用から deploy までの間と、deploy を戻した間に、前の版の Worker が足した行は、`normalized_url` が NULL のままで、比べる相手にならない。次に規則を変える migration が、NULL の行も作る予定だったが、0085(Speaker Deck と Docswell)は `normalized_url` が NULL の行を作らず、そのまま残す。作るには共通の規則をすべて SQL で書き直す必要があり、本番に NULL の行が何行あるかも確かめていない。埋めるときは、NULL の行だけを埋める migration を足す。
- 0085 の適用から deploy までの間に前の版の Worker が足した Speaker Deck・Docswell の行は、クエリの付いた形のまま残り、同じ資料のほかの行と集まらない。F47 と同じリリースで出すので、この間は短い。

### 整えた URL

`sanitizedUrlOf` は、`href` のクエリから、追跡用のもの(`TRACKING_QUERY`)と、サイトの `hrefDroppedQuery`(Luma の `tk`、Medium の `source`)だけを除く(F27-AC60、F27-AC61)。データは正規化と同じ `url-rules.ts` を読み、サイトはホスト名の末尾の `.` と先頭の `www.` を除いて決める。ほかの部分は変えない。クエリの残りの部分は、書いた順、値、空の部分、`%` の形をそのまま残し、path、末尾の `/`、port、`#` から後ろも残す。除くものがないときは、受け取った `href` をそのまま返す。クエリの名前は、書かれたとおりに比べる(`UTM_SOURCE` は除かない。正規化と同じ)。

見えない文字と向きを変える文字は、URL の解析(`parseHttpsUrl`)が path・クエリ・`#` から後ろで `%` の形にする(F27-AC52)。ホスト名の向きを変える文字は解析に失敗して断られ、ゼロ幅スペースは解析が取り除く。どちらでも、出るホスト名は、ブラウザが移る先と同じである。

足すときは、store(`addLink`)が作って `sanitized_url` に書き、一覧(`listLinks`)はそれを `href` として返す。画面(viewer と管理の枠)は `href` だけを使い、`url` は使わない。migration 0052 より前からある行は、migration の中で、同じ規則を SQL で書いて `url` から作る。`src/db/related-link-sanitized-migration.test.ts` が、SQL と `sanitizedUrlOf` の結果が同じであることを確かめる。規則を変えたときは、正規化と同じく、作り直す migration を足す。

### 押したときの確認の画面

viewer の関連リンクと、記事の中の外へのリンク(`https:`・`http:`・`mailto:`)には、`data-link-check` と `aria-haspopup="dialog"` が付く。回のページと外部資料の配信元にも同じ部品を使う。確認画面の初回 HTML は閉じた `dialog` である。

`LinkCheckPrompt` はページ内で修飾キーなしに押されたリンクの `href` 属性を読み、そのまま文字として表示する。「開く」は同じ `href`・`rel`・タブを持つ通常のリンクで、選ぶと移動を始めた次のタスクで閉じる。スクリプトが動かないときや修飾キーがあるときは、元のリンクをブラウザーが開く(F27-AC55、F27-AC56)。

`showModal()` で背景の操作を止め、最初のフォーカスを「キャンセル」に置く。Tab は確認画面内を巡回し、Escape・キャンセル・背景で閉じると起点のリンクに戻る。二重クリックやタップによる意図しない確定を防ぐため、開いた直後の500ms以内に始まったポインター操作は選択として受け付けない(F27-AC54、F27-AC58)。履歴から前の文書を復元したときも閉じ、ページの破棄時にイベント登録を解除する。旧版文書の `template` は既存の `/share.js` で動く。ブラウザーでの確認は `src/share/link-check.browser.test.ts` が担う。

仕様に書かれていない場合は、同じとみなさない側に倒す。同じとみなしすぎると、足したいリンクを断ってしまうが、別のままなら、作者が見て外せる。

- YouTube の、動画でないページ(チャンネルなど)と、`m.` のホストは、共通の規則だけ。`si` などは、YouTube のホストでは、どのページでも除く。
- ニコニコ動画の `nico.ms/<ID>` は、ID が `sm`・`so`・`nm` と数字のときだけ、動画のページと同じにする(`nico.ms` は生放送などの短縮にも使われる)。
- Vimeo の player のほかのクエリ(`badge` など)は残す。
- `%7E` と `~` のような、`%` の形の違いと、クエリの名前の大文字小文字は、そろえない。

## 見せる

viewer は、そのページを返す条件を満たす人に、リンクを出す。一般公開中のスライドは読者のだれにでも、作者のみのスライドは作者の preview だけに開くので、リンクの読み取りは版を選んだあとに、スライドの鍵で 1 回行う。ほかの人に開かない状態では、ページそのものが 404 になり、リンクは出ない(F27-AC9、AC10)。

どのリンクも、同じ形の 1 行で出す(F27-AC93)。`src/share/link-row.ts` の `linkRowOf` が、行き先と、題名の下に出すもの(サイト名か、コミュニティの名前)を決め、`src/share/viewer-links-frame.tsx` が描く。外部のスライドのページ(`src/communities/external-document-page.tsx`)も、同じ部品を使う。外へ出るリンクは `rel="noopener nofollow ugc"` を付け、新しいタブでは開かない(外部のスライドのページでは、新しいタブで開く)。行は、題名や説明と同じく、右下の丸に沿って折り返す文である。押せる高さ 44px は、行の間を空けずに、リンクの上下の `padding` でとる。長い題名は、切らずに折り返す。リンクが 1 件もないときは、何も出さない(F27-AC94)。

viewer の CSP は変えない。リンクは移動先を開くだけで、動画は埋め込まない(D-55)。

## 取り込まないもの

- 引用として数えない(F27-AC16)。引用の検出は、版の HTML の受け取りの確定だけが呼ぶので、関連リンクの経路は引用の表に書かない(テストで、共有 URL を足しても `citations` が空のままであることを確かめる)。
- 画像は取らない。題名は足す 1 回だけで、見せるときも、あとからも取り直さない(F27-AC29)。

## 題名の自動取得はしない

一度、題名を空にして足したときだけリンク先から題名を取る仕組みを作ったが(2026-11-23。#376)、同じ日に依頼者の判断で取り除いた。connpass の利用規約(第 7 条 17 号)のように、API 以外の方法での自動のアクセスを禁じるサイトがあるためで、いずれのサイトも取得しない(F27-AC42)。

- 題名は任意。入れなければ `title` は NULL で保存し、画面はサイト名(ホスト名)だけを出す(F27-AC95)。NULL を許す列は migration 0045 のまま(適用済みで、消すものはない)。
- 追加は `addLink` を呼ぶだけで、外へは出ない。MCP の答えの `titleSource` は `given` か `none`(F27-AC41)。
- 取り除いたもの: 取得(`title-client.ts`)、HTML の解析(`title-parse.ts`)、宛先の検査(`title-policy.ts`)、取得の入口(`api.ts`)、取得の前の確認(`readAddRoom`)、作者ごとの頻度の制限(`PAGE_SHOT_RATE_LIMITER` は元の用途の、ページの撮影だけに戻した)、取った題名を整える `fetchedTitleOf`。
- 将来、取得を足すなら、サイトごとの利用規約を確かめ、API が提供されているサイトだけを対象にする。

## 消す

`src/decks/deletion-store.ts` の `deletionSteps` が、スライドを削除済みにする同じ batch で、そのリンクを消す。スライドの削除と、退会(持っているすべてのスライド)の両方に効く(F27-AC18、AC19)。削除済みのスライドには、リンクを足せない。
