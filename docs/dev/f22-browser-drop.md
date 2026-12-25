# ドロップして置くための実装設計

[スライドを、ドロップして置く](../features/f22-browser-drop.md)を実装するための契約。受け取り(開始、ファイルごとに送る、確定)を GitHub から切り離し、ログイン中の作者の session で始める形にする。[AI エージェントから置く](../features/f23-agent-upload.md)も、同じ開始を呼ぶ。

状態: 実装済み(2026-11-20)。この文書は、実装に合わせてある。作業 R に残したものは、末尾にある。

## 変えること、変えないこと

| 項目 | これまで | これから |
| --- | --- | --- |
| 開始の本人確認 | GitHub Actions の OIDC の token | ログイン中の作者の session(cookie)。MCP は、その認可で同じ関数を呼ぶ |
| スライド(deck)の作り方 | リポジトリの連携(`POST /my/slides/connect`) | 最初の受け取りの開始が、スライドも作る |
| 二重に受け取らないための鍵 | deck、repository、実行番号、attempt、一覧の digest | 送り手が決める `attempt`(下の「同じ内容を二重に受け取らない」) |
| 確定のあとの公開 | リポジトリに従う方式なら、workflow の指定どおりに公開する | 何もしない。公開と入れ替えは、作者がスライドの編集で押す |
| ページを伝える script | uploader(`scripts/upload.mjs`)が足す | 送り手(ブラウザの JS、MCP の受け口)が足す。判定は同じ処理を共有する |

次のものは、そのまま使う。

- ファイルごとの送信(`PUT /api/uploads/:id/files/:fileId`)、確定(`POST /api/uploads/:id/finalize`)、状態(`GET /api/uploads/:id`)。一時の資格情報(Bearer)で認可する。
- 一覧の検査(`src/uploads/inventory.ts`)、上限(`src/uploads/limits.ts`)、開始の拒否の記録(`src/uploads/rejections.ts`)、容量の予約、受信の lease、R2 の checksum の検証、期限切れと orphan の掃除(`src/uploads/cleanup-store.ts`)。
- 確定のときに `index.html` から題名、説明、表紙を読むこと。
- 招待制(招待したメールアドレスの一覧 `invited_emails`)と、アカウントの停止。

## 経路

| 経路 | 認可 | 動作 |
| --- | --- | --- |
| `POST /api/slides` | 作者の session | 新しいスライドを作り、その最初の受け取りを始める |
| `POST /api/slides/:deck/uploads` | 作者の session | 自分のスライド(`:deck` は slug)の、新しい版の受け取りを始める |
| `GET /api/uploads/:id` | 一時の資格情報 | 受け取りの状態と、ファイルごとの受領を返す |
| `PUT /api/uploads/:id/files/:fileId` | 一時の資格情報 | 1 ファイルを受け取る |
| `POST /api/uploads/:id/finalize` | 一時の資格情報 | 全ファイルを確かめ、版を `ready` にする |
| `POST /my/slides/:deck/slug` | 作者の session | 1 度も公開していないスライドの、URL の名前を変える(フォーム) |

開始の 2 つは、本文が JSON である。

```json
{
  "attempt": "k3Jx…(送り手が作る 16〜64 文字)",
  "entry": "index.html",
  "files": [{ "path": "index.html", "size": 1234, "sha256": "…" }],
  "name": { "title": "<title> の文字列", "fileName": "talk.zip" }
}
```

`name` は `POST /api/slides` だけが読む。URL の名前の元にするだけで、保存する題名は、これまでどおり確定のときに `index.html` から読む。

開始の応答は、これまでの受領票(`deploymentId`、`state`、`expiresAt`、`credentialExpiresAt`、`statusUrl`、`failureReason`、`files`)に、`credential`、`slug`、`manageUrl`(`/my/slides/<slug>`)を加えたものである。`commit` は返さない。送り手は、確定の応答が `ready` になったら `manageUrl` へ移る。

### 開始を 1 つの関数にする

本人確認(誰が、どの手段で)と、開始そのもの(上限、session の作成、資格情報の発行)を分ける。開始は、次の入力を受け取る 1 つの関数にする(`src/uploads/api-shared-routes.ts` の `startUpload(c, start)`)。`c` は `env` と `req.url` を持つものなら何でもよく、どの経路の context も渡せる。

| 入力 | 内容 |
| --- | --- |
| `ownerUserId` | 作者の利用者の id(Better Auth の `auth_user.id`)。呼ぶ側が、認可を済ませた値を渡す |
| `source` | `browser` か `mcp`(`src/db/schema.ts` の `UploadSource`)。出どころとして版に記録する |
| `target` | `{ kind: 'version', deck }`(新しい版を受け取る、作者自身のスライド。`resolveDeck` の結果の `id` と `slug`)か、`{ kind: 'new', name }`(新しいスライド。`name` は `title` と `fileName`) |
| `attempt`、`inventory` | 本文を解析した値(`src/uploads/start-request.ts` の `parseStartRequest`、`src/uploads/inventory.ts` の `parseInventoryStructure`) |

戻り値は、開始の応答そのもの(受領票、`credential`、`slug`、`manageUrl`)である。断るときは、状態と `code` を持つ例外を投げる。`deckUploadsApi` の経路はそれを JSON の応答に変えるので、別の入口から呼ぶときは、同じ変換をするか、例外の `status`・`code`・`details` を読む。

ブラウザの経路は、session と CSRF を確かめてから `source: 'browser'` で呼ぶ。作業 G の MCP の受け口は、OAuth の認可から `ownerUserId` を得て、`source: 'mcp'` で呼ぶ(差し替えのときは、`resolveDeck` で自分のスライドを引いて渡す)。cookie も `Origin` も要らない。渡された `ownerUserId` が登録された作者であること、停止中でないこと、新しい版のときはそのスライドの持ち主であることとスライドが削除待ちでないこと、それに上限と容量の判定は、関数の中で確かめる(合わなければ 403)。途中で止まった受け取りの入れ替えも、関数の中にある。どちらの入口でも同じになる。送信と確定でも、入口によらず、要求のたびに確かめ直す。


## 認可

- **開始。** 有効な session、メールアドレスの招待、アカウントの停止状態を検査する。招待の解除をこのリクエストで初めて検出した場合、全端末の session を取り消し、招待制では 403 と `code: invitation_only` を返す。ヘッダーの `/api/session` などが既に session を取り消していた場合は、未ログイン時と同じ 401 と現在の登録方式(`signupMode`)を返す。招待制の 401 ではログイン切れと現在は招待制であることを、公開登録中の 401 ではログインし直す方法を案内する(F22-AC16、F22-AC38)。
- **ほかの人のスライド。** `:deck` は、session の作者の slug として引く(`resolveDeck`)。ほかの人のスライドは見つからず、存在しないスライドと同じ 404 になる(F22-AC17)。
- **送信、確定、状態。** 一時の資格情報の hash が版の行と合うことに加えて、要求のたびに、スライドの持ち主がいまも登録された作者で、停止中でなく、スライドが削除待ちでないことを確かめる。登録から外す、停止する、スライドを消すと、発行済みの資格情報での送信も止まる。
- **GitHub の OIDC。** 検証の処理(`src/uploads/oidc.ts`)ごとなくす。`Authorization: Bearer <OIDC の token>` を開始に送っても、session がないので 401 になる(F22-AC18)。

一時の資格情報は、開始の応答でだけ渡す。有効期間は 1 時間(`credentialSeconds`)。ブラウザは、変数に持つだけで、URL、cookie、IndexedDB、`localStorage` に置かない。期限が切れたら、同じ `attempt` で開始をやり直すと、新しい資格情報に替わる(古いものは失効する)。

### CSRF

cookie で認可して書き込むのは、開始の 2 つと `POST /my/slides/:deck/slug` だけである。

- cookie は `SameSite=Lax` なので、ほかのサイトからの POST には付かない。
- 開始は、`Origin` ヘッダーが、要求を受けた URL の origin と一致することを求める(`src/uploads/start-request.ts` の `isOwnOrigin`)。一致しない、`null`(sandbox の iframe)、ヘッダーがない要求は、`Content-Type` が何であっても 403 にする。`hono/csrf` の `csrf()` は、フォームの型(`application/x-www-form-urlencoded`、`multipart/form-data`、`text/plain`)のときだけ `Origin` を見るので、JSON を受ける開始には使わない。
- 開始は `Content-Type: application/json` だけを受け付け、それ以外は 415 にする。ほかの origin の script がこの型で送るには preflight が要り、CORS を許していないので届かない。`Origin` の検査の、もう 1 枚の守りである。
- `POST /my/slides/:deck/slug` はフォームなので、既存のフォームと同じ `csrf()` を通す。

送信、確定、状態は cookie を読まない。資格情報を知らないサイトからは呼べないので、CSRF の対象にならない。

## 同じ内容を二重に受け取らない

GitHub の実行番号の代わりに、送り手が `attempt` を作る。ブラウザは、ドロップ 1 回につき `crypto.randomUUID()` で 1 つ作り、その受け取りが終わるまで使い続ける。未ログインで預かったファイルには、預かるときに作った `attempt` をいっしょに保存する。

- 保存する鍵(`deployments.idempotency_key`)は、新しいスライドなら `new:<作者の ID>:<attempt>`、新しい版なら `<deck の ID>:<attempt>` にする。作者や deck をまたいで衝突しない。
- 同じ鍵の開始が来たら、新しい行を作らずに、同じ受け取りを続ける。資格情報を新しくし、受領済みのファイルを応答で示すので、送り手は残りだけを送る。新しいスライドの開始では、スライドも 2 つ目を作らない。
- 同じ鍵で、一覧の digest が違う開始は 409 `inventory_conflict` にする。ファイルを直して送り直すときは、送り手が新しい `attempt` を作る。
- 期限切れ(`session_expired`)や失敗(`session_failed`)の受け取りは続けられない。送り手は、新しい `attempt` で始める。

### 途中で止まった受け取り

同時に開いておける受け取りは、作者 1 人につき 1 つである(`activeSessions`)。送り手が途中で止まると(タブを閉じる、通信が切れる、script を止める)、その `attempt` を知っているものがいなくなり、受け取りは期限(24 時間)まで開いたまま残る。そのままでは、次の開始がすべて 429 `upload_busy` になる。

そこで、新しい開始は、誰も送っていない古い受け取りを放棄して入れ替える。

- 開始が、開いている受け取りのために断られるとき(同時の数、または予約済みの容量)、その作者の `uploading` の受け取りのうち、ファイルを受信中でないもの(受信の lease がない、または切れている)を `expired` にし、期限をいまにする(`src/uploads/start-store.ts` の `expireIdleSessions`)。1 件でも放棄できたら、開始をもう一度だけ試す。
- ファイルを受信している最中の受け取り(lease が有効。長くて `receiveLeaseSeconds`)は放棄しない。このときは、これまでどおり 429 `upload_busy` を返し、送り手は少し待ってやり直す。
- 放棄された受け取りの送り手がまだ動いていたら、次の要求で 409 `session_expired` を受けて止まる。2 つのタブで同時に送ると、あとから始めたほうが残る。
- 放棄は、期限切れと同じ状態にするだけである。受信済みのファイルは、期限切れの受け取りと同じ掃除が消す。`decks` の公開の列には書き込まないので、公開中の版は変わらない(F22-AC20)。
- 上限に空きがあるとき(`activeSessions` が 2 以上で、まだ 1 つしか開いていない、など)は、何も放棄しない。

ページを 2 回読み込んで同じファイルを 2 回ドロップしたときは、`attempt` が違うので、スライドが 2 つできる。これは作者の操作どおりで、要らないほうはスライドの編集で消せる。

## スキーマ

migration `0029` で、`deployments` から GitHub 由来の列を消し、出どころの列を足す。

| 列 | 扱い |
| --- | --- |
| `source_sha`、`run_id`、`run_attempt`、`actor_id`、`repository_id`、`owner_id`、`source_ref` | 消す(`ALTER TABLE … DROP COLUMN`)。どの索引、CHECK、外部キーにも使われていない |
| `source` | 足す。`browser` か `mcp`(CHECK 制約)。`NOT NULL DEFAULT 'browser'` |
| `idempotency_key`、`inventory_digest` | 残す。鍵の作り方だけが変わる |
| `publish_intent`、`start_revision` | 消す。リポジトリに従う公開といっしょに、migration `0034_manual_publication.sql` で取り除いた(F22-AC31) |

- 既存の行を新しい形へ移す処理は書かない。本番のデータは空にする前提である。`source` の `DEFAULT` は、SQLite が `NOT NULL` の列を足すのに要るために付けるもので、コードは必ず値を渡す。ローカルに残っている GitHub 由来の版は、`browser` と表示される。
- 表を作り直さないので、`deployments` を指す表(`decks`、`upload_files`、`preview_launches`、`content_sessions`、`citations`)と、その行は変わらない。空の D1 に最初から最後まで適用できる(F22-AC19)。
- 1 つ前の版のコードは、消した列に書き込むので、この migration のあとでは動かない。deploy を戻せることは求めない前提である。

`decks` の `publication_mode`、`author_revision`、`ci_run_id`、`ci_run_attempt` と、表 `repository_bindings` は、GitHub 連携を取り除く作業で消した(migration `0033_drop_repository_bindings.sql`、`0034_manual_publication.sql`。F22-AC31)。どちらも表を作り直さないので、`decks` と `deployments` の行は変わらない。公開の方式は手動だけである。

## スライドを作る

`POST /api/slides` は、スライドの行と、受け取りの行を、1 つの D1 の batch で作る(`src/uploads/start-store.ts` の `insertDeckWithSession`)。batch は 3 つの文からなる。スライドを足す、受け取りを足す、受け取りのないスライドを消す。受け取りが断られたときは、足したスライドも同じ batch の中で消えるので、中身のないスライドは残らない。

- スライドの鍵(`decks.id`)は乱数にする。URL の名前(`decks.slug`)は、下の規則で決める。
- 作者の累計本数に上限はない。新規作者の日次上限は、スライドを作る INSERT の条件で検査する。
- 受け取りの上限で開始を断ったとき(`start_rejected`)は、スライドも作らない。拒否の記録(`failed` の版)も残さず、応答に `deploymentId` を付けない。記録を残すのは、版の履歴を持つスライドがあるとき、つまり新しい版の開始のときだけである。
- 同じ `attempt` の開始がもう一度来たら、前に作ったスライドの受け取りを続け、2 つ目のスライドを作らない。そのスライドが消されていたら 403 にする。

#### 版のないスライドを残さない

最初の受け取りが終わらなかったスライド(送り手が途中で止まった、失敗した、期限が切れた、新しい開始に入れ替えられた)は、版を 1 つも持たない。これを、スライドとして扱わない。仕様にない細部なので、ここで決めた。

- 「版のないスライド」は、`ready` の版が 1 つもなく、開いている受け取り(`uploading` で期限内)もないスライドである。
- 新しいスライドの開始は、名前を決める前に、その作者の版のないスライドを手放す(`src/uploads/start-store.ts` の `releaseEmptySlides`)。手放したスライドは、削除待ちにし(`deleted_at`)、URL の名前を、誰にも付かない名前(`gone-` と乱数)に替える。行、受け取りの記録、R2 のファイルは、削除したスライドと同じ掃除が消す。
- そのため、版のないスライドは、本数の上限に数えられず、名前もふさがない。同じファイルを置き直せば、`-2` ではなく、元の名前になる。一覧にも出なくなる。
- 開いたままの受け取りを入れ替えたとき(上の「途中で止まった受け取り」)は、入れ替えのあとにもう一度手放してから、名前を決め直す。
- 手放すのは、新しいスライドの開始のときだけである。それまでは、版のないスライドが一覧に残ることがある(名前は URL の名前で出る)。作者が開いて、差し替えの枠から置き直すこともできる。
- ブラウザの経路でも、ほかの入口(MCP)でも、同じ `startUpload` の中で行う。

### URL の名前を決める

純粋な関数にしてある(`src/decks/slug-name.ts` の `slugBase`、`freeSlug`、`chosenSlug`)。

1. 元にする文字列を、`name.title`、`name.fileName`(最後の拡張子を除く)、`slide` の順に試し、slug にできた最初のものを使う。
2. slug にする: NFKC で正規化し、英字を小文字にし、`a-z0-9` 以外の続きを `-` 1 つに置き換え、前後の `-` を取り、64 文字で切って末尾の `-` を取る。空になったら、その元は使えない。日本語だけの題名は空になるので、ファイル名へ進む。
3. 予約した名前は、そのままでは使わない。`new`、`connect`(`/my/slides` の下の固定の経路)と、`following`、`followers`(`/@handle` の下の一覧。F21-AC20)。
4. 同じ作者に同じ名前のスライドがあるとき、または予約した名前のときは、`-2`、`-3` と順に付ける。付けた結果が 64 文字を超えないように、元を切り詰める。

空きを決める処理は、作者の slug を読んで純粋な関数で選び、`UNIQUE(owner_user_id, slug)` に当たったら読み直してやり直す(3 回まで)。削除待ちのスライドの名前も、掃除が終わるまでは使用中として扱う。

### URL の名前を変える

スライドの編集の URL の枠(`shareUrlFrame`)は、公開する前で、名前を変えられる間だけ出る。高さ 44px の小さな 1 行(`panel-compact`)に、「URL を変える」の `details` を置き、開くと `prefixed-field` の入力欄と「変更する」が出る(script なしで動く。断られたときは `open` で戻る)。URL 自体とコピーのボタンは出さない。公開前は読者が開けず、渡す URL は公開してから viewer の共有で写せるためで、公開前にも URL を見せたほうがよいかは、いまの方針(公開前は変える欄だけ)で進めている。公開した後は、枠が出ない(変えた結果の通知があるときだけ、その 1 行が出る)(F22-AC46)。フォームで `POST /my/slides/:deck/slug` に送る(既存のフォームと同じ `csrf()` と `requireOwner`)。どの結果でも、303 で スライドの編集へ戻り、`?slug=` の値で結果を伝える。

- 変えられるのは、読者に URL を渡したことがないスライドだけである。条件は、`first_published_at`・`public_deployment_id`・`resume_deployment_id` がどれも NULL で、削除待ちでないこと(`src/decks/rename-store.ts` の `renameDeck`)。1 度でも公開したら、止めたあとも変えられない(F22-AC14)。`first_published_at` だけでなく公開の向き先も見るのは、この列ができる前に公開されたスライドが、日時を持たないまま公開中でありうるためである。
- 条件は、1 つの UPDATE の `WHERE` に入れてある。名前を打っている間に公開が入れば、公開が勝つ。
- 変えられないスライドでは、入力欄を `readonly` にして、フォームもボタンも出さない。
- 形式に合わない名前(`invalid`)、予約した名前(`reserved`。`following`、`followers`、`new`、`connect`)は、理由を示して断る。自動で `-2` を付けない(作者が自分で選ぶため。`chosenSlug`)。
- 同じ作者のほかのスライド(削除待ちを含む)と重なる名前は、`UNIQUE(owner_user_id, slug)` が断り、`taken` を返す。ほかの作者の同じ名前とは、ぶつからない。
- 変えたあとは、新しい `/my/slides/<slug>` へ移る。古い名前の URL は 404 になる(公開前なので、渡した相手はいない)。

## 送り手(ブラウザ)

アップロードの画面(`/upload`。`src/drops/upload-page.tsx`)、スライドの管理、新しい版への差し替えは、同じ BarefootJS の `DropZone` を使う。どこの枠かは `placement` で渡す。管理・編集では本人の意図した資料に対して、サーバーが JSX を描画する。ボタンは初期 HTML では無効で、部品が起動してから使える。ファイル処理のモジュールは操作時に読み込む。

| ソース | 役割 |
| --- | --- |
| `components/HomeDrop.tsx` | トップにファイルを重ねたときの枠と、`/upload` への受け渡し |
| `components/DropZone.tsx` | ファイル選択、ドラッグ、進捗、拒否理由、再試行、キーボードのフォーカス。画面を離れると進行中の操作を取り消す |
| `src/drops/receiver-client.ts` | 認証応答、ファイル検査、受領、保留、再入場の順序をつなぐ |
| `src/drops/browser-client.ts` | IndexedDB、タブ内の継続印、ファイルの題名、HTTP と同一 origin の遷移先 |
| `src/drops/browser.ts`、`send.ts` | ファイルの種類と大きさ、zip の展開、送信先、進捗と再試行 |

以前の HTML は固定 URL の `/drop.js` と `/drop-core.js` を参照しており、ハッシュ付き資産の履歴に入っていない。旧 HTML の読み込みや、既に起動した旧 module からの import を継続できるよう、main の静的資産にこの 2 ファイルを残す。現在の画面はこの組を取得しない。

判断と変換は、純粋な関数として `src/drops/` に置いてある。

| 処理 | 置き場 | 内容 |
| --- | --- | --- |
| 種類と上限の検査 | `src/drops/precheck.ts` | 種類(HTML 1 ファイルか zip)、ファイルの数、ファイルの名前、1 ファイルの大きさ、版の合計。最初に当たったものを、数やファイルの名前といっしょに返す。名前の規則(`.` で始まる名前、`%`・`?`・`#`・`:`、`node_modules`、`credentials*` など。ファイルとフォルダの同名も)は、サーバーが一覧を検査するのと同じ関数(`src/uploads/path-rules.ts`)を使うので、サーバーが断る名前は、送る前に、どのファイルかを示して断る。断る理由は、規則ごとに分けて返し(`uploadPathProblem`。長さ、`_preview` の下、使えない文字、`.` で始まる名前、置けない名前、プログラムとして動く種類、ファイルとフォルダの同名)、文言もその理由ごとに変える。サーバーが使う `isUploadPath` は、同じ関数が何も返さないことを見るだけなので、規則は 1 か所のままである。未ログインの人には、預かる前に断る。上限は `src/uploads/version-limits.ts`(サーバーの既定値と同じ定数)、受け取れる種類は `src/uploads/media-types.ts`(サーバーと同じ表)を使う |
| 一覧 | `src/drops/plan.ts` | ドロップした byte のまま、path、size、SHA-256 を作り、その大きさで上限を確かめる。ページを伝える script は足さない(配信の側が版のトップへ差し込む。[共有 URL と配信の実装設計](f03-sharing.md#差し込み)) |
| 送る | `src/drops/send.ts` | 開始、未受領のファイルを 1 つずつ送信、確定。通信そのもの(`request`)と待ち時間(`wait`)は引数で受け取る。資格情報の期限切れ、`files_missing` は、同じ `attempt` で開始からやり直す(4 回まで)。429・5xx・コードのない 409 は、間隔を倍にしながら 5 回まで試す。断られた理由は、種類(`sign_in`、`invitation_only`、`deck_limit`、`limit` と上限の名前、`busy` など)で返す |
| 文言 | `src/drops/text.ts` | 断った理由と、受け取り中の表示。日本語と英語 |
| zip を読む | `src/drops/zip.ts` | central directory からファイルの一覧を読み(`readZipDirectory`)、1 つずつ展開する(`unpackEntry`。`DecompressionStream('deflate-raw')`。依存は足していない)。対応するのは、無圧縮と deflate。暗号化、zip64、ほかの圧縮方式、UTF-8 でない名前、シンボリックリンク(UNIX で作った項目のうち、mode がリンクのもの)は、理由を示して zip ごと断る。シンボリックリンクは、そのまま展開すると「リンク先のパスが書かれたファイル」になり、スライドが黙って壊れる。無視せずに断るのは、仕様にない細部で、ここで決めた。`..`・絶対パス・`\`・制御文字を含む名前、同じ名前の重複も、zip ごと断る。展開は、一覧に書かれた大きさを超えた時点でやめ、大きさと CRC-32 が一覧と合わないものは断る(展開後の大きさを偽る zip のため) |
| 根を決める | `src/drops/root.ts` | `__MACOSX/`、`.DS_Store`、`._` で始まるファイル(AppleDouble。macOS が、exFAT や SMB の上のファイルの隣に足すもの)を除く。`._*` を無いものとして扱うのは、仕様にない細部で、ここで決めた(`__MACOSX/` の中身と同じものが、別の置き方で入っているだけのため)。直下に `index.html` があればそこ、なければ、全ファイルが 1 つのフォルダの下にあり、その直下に `index.html` があるときに、そのフォルダを根にする。決まらなければ断る |
| 配信設定ファイルを除く | `src/uploads/ignored-files.ts`(`isHostingConfigFile`、`withoutHostingConfig`) | 根の下の相対 path が、ちょうど `_redirects` か `_headers` のファイルを、無いものとして扱う(F22-AC48)。大文字違い、拡張子つき、フォルダの下(`sub/_redirects`)は、別のファイルなので除かず、検査が断る(F22-AC51)。ブラウザの `zipDrop` と、AI エージェントの受け口(`src/mcp/files.ts` の `prepareTextFiles`、`src/routes/mcp.all.ts` の `save(slide_upload, files指定)`)が、この 1 か所の判断を使う。`__MACOSX/` などを除く「根を決める」の段とは別に、根を決めて相対にしたあとで適用する。トップの 2 つは、根を決める前の path では、フォルダの中にあるかトップにあるかが決まらないためである。除くのは、数・大きさ・種類を検査する前、展開する前、ハッシュを作る前である。除いた 2 つは、上限に数えず、一覧(inventory)にも、送り先の一覧にも、保存にも入らない |
| zip を一覧にする | `src/drops/plan.ts` の `zipDrop`・`planZip` | 根の下のファイルを、zip の一覧の大きさで先に検査し(数、種類、1 ファイル、合計)、通ったものだけを展開する。zip そのものが 1 つの版の上限の 2 倍を超えるときは、読まずに断る |

サーバーは、ブラウザの検査を信用しない。一覧の検査と上限は、これまでどおり開始のときにサーバーが行う。題名から URL の名前を決めるための `name.title` は、`src/drops/browser-client.ts` が `DOMParser` で読んで送る(保存する題名は、確定のときにサーバーが読む)。

失敗のあとの置き直しは、同じ受け取りを続ける。送信が終えられなかったとき(通信の失敗など。サーバーが受け取りを閉じたときと、理由を付けて断ったときを除く)、枠は、その `attempt` と、送った一覧(path と SHA-256)を覚えておく。次にドロップされたものの一覧が同じなら、同じ `attempt` で送る(`src/drops/attempt.ts`)。サーバーは同じ受け取りを続けるので、2 つ目のスライドはできない。覚えているのは、ページを開いている間だけである。ページを離れたあとの置き直しは新しい `attempt` になるが、前の受け取りが残した版のないスライドは、開始のときに手放される(「版のないスライドを残さない」)ので、名前は `-2` にならない。

受け取りの間は「ファイルを選ぶ」を隠す。キーボードで操作していた人のフォーカスは、枠の題に移し、枠が元に戻ったときにボタンへ戻す。受け取りの間に重ねてドロップされたものは、何も言わずに受け取らない。中身が 0 byte の HTML は、読まずに断る。

受け取りが終わると、`getDropDestination`(`src/drops/browser-client.ts`)が行き先を決める。新しいスライドは、開始の応答の `viewUrl`(作者の viewer)へ、同じ origin のときだけ移る。ハンドルがなく `viewUrl` がないときは `manageUrl`、それも違えば `/my/slides/<slug>` である。新しい版をスライドの編集に落としたときは、`/my/slides/<slug>` を開き直す。

### トップに重ねて置く

トップには、いつも見える枠を置かない。ファイルを画面に重ねたときだけ、`HomeDrop` が画面いっぱいに枠を出す(F22-AC60)。はなすと `/upload` へ移り、そこで置いたときと同じに進む。受け取りの部品(`DropZone`)をトップで読み込まないためと、断る理由や進みぐあいを 1 か所だけで出すためである。

- ファイルは、IndexedDB(データベース `slide-drop`、store `pending`)に、乱数の値を鍵にして置き、`/upload?drop=<値>` を開く。鍵を分けるので、2 つのタブで続けて置いても、互いに上書きしない。`/upload` は、値が記録と合い、10 分以内のときだけ受け取り、記録を消して、アドレスから値を外す(`src/drops/browser-client.ts` の `hand`、`src/drops/stash.ts` の `filesHanded`)。受け取ったあとは、枠に置かれたときと同じ処理を通る。受け取られなかったファイルは、10 分を過ぎたら、次に `/upload` を開いたときに消す。
- IndexedDB が使えない、または空きがないときは、ファイルを渡せない。`/upload` を開き、枠の中で、もう一度ドロップするよう伝える。前に預かったファイルがあっても、代わりには出さない。空きがないことは、書き込みの要求が成功したあとに分かることがあるので、transaction が終わるのを待ってから移る。未ログインで預かるときも同じである。
- 中身を読まずに断れるもの(2 つ以上のファイル、5 MB を超える HTML、20 MB を超える ZIP、HTML でも ZIP でもないもの、フォルダー、空のファイル)は、名前と大きさだけを渡す(`handedOf`)。断れるかは、枠に置かれたときと同じ関数(`src/drops/precheck.ts` の `refusedUnread`)で決める。動画などを重ねてはなしたときに、大きな中身を写さないためである。
- 画面の中の画像やリンクをドラッグしたときは、枠を出さない(`dragstart` から `dragend` まで)。ブラウザによっては、画面の中の画像も「ファイル」として届くためである。
- 重なっているかは、入った部品と出た部品の数で決める(`src/drops/drag-depth.ts`。`/upload` の枠も同じ)。どこへ移ったかは、Safari が教えない。
- ドラッグの間、マウスの動きは画面に届かない。マウスが動いたら、終わったという知らせが届いていなくても、ドラッグは終わっているので、枠を消す(`/upload` の枠に出る「ここで、はなしてください」も同じ)。

### 未ログインで預かる

預かるのは、`/upload` の枠だけである(`data-drop-stash`)。スライドの管理とスライドの編集は、作者しか開けない。

- `/upload` は、誰にでも同じ画面なので、`DropZone` がログインの状態を知る必要がある。共通ヘッダーの AccountMenu が `GET /api/session` を 1 回送り、ドロップ枠も `window.slideSession` を通じて同じ応答を読む。`/share.js` が先に待ち受けるため、枠とヘッダーのどちらが先に起動しても要求は1回で済む。ログアウト・退会の開始時には未完の応答も失効する。ヘッダーのないページでだけ、自分で聞く。
- 未ログインの人がファイルを選ぶと、ログイン中と同じ検査(種類、上限、zip の中身)を済ませてから、ブラウザの IndexedDB に預かる。データベース `slide-drop`、store `pending`、固定の鍵 `drop` の 1 件で、中身は、選んだファイルそのもの(`File`)、`attempt`、預かった時刻である。新しく選ぶと置き換える。この時点では、サーバーに何も送らない(F22-AC9)。
- 枠は「選んだ後」の表示になる(線を実線にし、ファイル名と大きさ、「ログインして続ける」、「別のファイルにする」)。「別のファイルにする」は、預かりを消して元の枠に戻す(F22-AC12)。
- 「ログインして続ける」は `/login?to=upload` へ進む。`to` は、ログインの戻り先の指定で、`src/auth/landing.ts` の `landingOf` が受け付ける。既存の仕組み(Better Auth の `callbackURL`)に、行き先を足しただけである。
- 預かったファイルを自動で受け取るのは、「ログインして続ける」を押して、ログインして戻った、その 1 回だけである。仕様にない細部なので、ここで決めた。預かりは、誰が預けたかを持たないので、「預かりがある」かつ「ログイン中」だけで受け取ると、同じブラウザで別の人がログインしたときや、本人がやめたつもりのときに、確認なしにスライドができてしまう。
  - 預かりを枠に出すたびに、乱数の値(`crypto.randomUUID()`)を 1 つ作り、「ログインして続ける」の行き先に付ける(`/login?to=upload&drop=<値>`)。ボタンを押したときに、そのタブの `sessionStorage`(鍵 `slide-drop-continue`)に、預かりの `attempt`、その値、押した時刻を印として置く。ログインは、形の合う値(英数字と `-`・`_` の 16〜64 文字)だけを、戻り先に付けて返す(`/upload?drop=<値>`。`src/drops/stash.ts` の `uploadPath`。形の合わない値は捨てて `/upload` に戻す)。戻った画面は、印を読んだらすぐ消し、アドレスからも値を外す。受け取りを始めるのは、印の `attempt` が預かりと合い、アドレスの値が印の値と合い、押してから 10 分以内のときだけである(`isContinuing`)。
  - 印は 1 回で消えるので、再読み込み、戻るボタンでは、もう一度は受け取らない。`sessionStorage` はタブごとなので、別のタブでは受け取らない。「続ける」を押したあと ログインの画面でやめた人の印は、タブに残る。そのタブで別の人がヘッダーからログインして画面を開いても、アドレスに値がないので受け取らない。値は、その 1 回のログインの戻りにしか付かない。それでも、やめた人のログインの画面を、別の人がそのまま使ってログインを終えると、印と値が揃う。これは区別できないので、10 分の期限で狭める。値はスライドや作者を指さないので、アドレスや履歴に残っても、それだけでは何も起きない(印と預かりが同じタブにあるときだけ意味を持つ)。
  - ログイン中の人が `/upload` を開いたら、預かりを必ず消す。続ける人のファイルは、消したうえで、ページが持ったまま送る。続ける人でないとき(ヘッダーからログインした、別の人がログインした、印の期限が切れた)は、何も送らず、何も出さない。預かりを残すと、その人がログアウトしたあと、次に未ログインで開いた別の人に、ファイルの名前と大きさが出るためである。その代わり、預かりを出したままのタブとは別のタブで、ログイン中に `/upload` を開くと、預かりは消える。元のタブで「続ける」を押しても、戻った先はふつうの画面になり、もう一度選ぶことになる(エラーは出ない)。別のタブにいる人が預けた本人かどうかは分からないので、消すほうを選んだ。
  - 受け取りは、預かったときの `attempt` で始める。通信の失敗などで終えられなかったときは、枠に理由と、そのファイル、「もう一度送る」を出す。押すと、同じ `attempt` で続きから送る。ファイルは、そのページを開いている間だけ持つ(読み込み直すと、選び直しになる。自動ではやり直さない)。サーバーが理由を付けて断ったときは、理由だけを出して元の枠に戻す。
- ログインの状態が分かるまで、何も送らない。ドロップは `GET /api/session` の答えを待つ。答えが未ログインなら、預かりに回す(F22-AC9)。答えが取れなかったとき(429、5xx、通信の失敗)は、ドロップのときにもう 1 度だけ聞き直し、それでも取れなければ、何も送らず、預かりもせずに、「確かめられませんでした。もう一度お試しください」に当たる文言を出す。未ログインと同じ「ログインして続ける」は出さない(ログイン中の人には、押しても状況が変わらないため)。画面を開いたときに答えが取れず、預かりがあるときは、預かりも印もアドレスの値もそのままにして、読み込み直すよう伝える。読み込み直して答えが取れれば、ログインから戻った 1 回として扱う。
- 預かりがなければ、ふつうのログイン中の画面を出す(F22-AC11)。保存されていたものがファイルでない、`attempt` の形でない、24 時間を過ぎている(`src/drops/stash.ts` の `freshStash`)ときは、消して、無かったものとして扱う。
- ログイン中のつもりでドロップしたのに、session が切れていた(開始が 401)ときは、そのファイルを預かって「選んだ後」の表示にする。
- ブラウザが IndexedDB を使わせないとき(一部のプライベートウィンドウ)は、預からずに、ログインしてからもう一度ドロップするよう伝える。

招待制との関係(F22-AC16):

- 登録されていないアカウントでログインしようとした人は、`/auth/invitation-only` に着き、ログインできない。画面には未ログインのまま戻るので、預かりは送られない。
- ログイン中に登録から外された人は、`/api/session` には未ログインとして見える(`ownerSession` が、登録にない人を作者として扱わないため)。`/upload` でドロップすると、ファイルは預かりになり、何も送られない。「ログインして続ける」から進むと、ログインが断られ、招待制であることが伝わる。スライドの管理や スライドの編集を開いたままドロップしたときは、開始が 403 `invitation_only` で断られ、枠の中に招待制であることが出る。

## 新しい版を置く

スライドの編集のドロップ枠(`slideFrame` の中。`data-drop-zone="replace"`、`data-deck` に slug)は、`POST /api/slides/:deck/uploads` で新しい版を受け取る。受け取りが終わると、同じページを開き直し、「まだ公開していない新しい版」の行が出る。確定しても、公開中の版(`decks.public_deployment_id`)は変えない。作者は、その行の「この版を公開する」(既存の公開の操作。行は F02-AC10〜F02-AC14 の 2 行まで)で入れ替える(F22-AC15)。受け取りの失敗や再送が公開中の版に触れないことは、受け取りの処理が `decks` の公開の列に書き込まないことで保つ(F22-AC20)。

## 確かめるためのデータの入れ方

`scripts/upload.mjs` は、作者の cookie で開始する、ローカルと確認のための送り手にする。`SLIDE_OWNER_COOKIE`(`__Host-slide_owner=…`)と `SLIDE_ID`(slug)を受け取り、`POST /api/slides/:deck/uploads` で始める。GitHub Actions のための出力(`GITHUB_OUTPUT`、マスク)と OIDC の取得は消す。

`scripts/demo-citations.mjs` と `scripts/verify-upload.mjs` は、ローカルの D1 に作者の session とスライドの行を作り、そのあとは実際の経路(session での開始、送信、確定)を通す。版の行を D1 に直接は作らない。Worker に、認証を迂回する経路は足さない。

作者の session の行と、Better Auth が署名する形の cookie は、`scripts/owner-cookie.mjs` の純粋な関数が作る。Worker は自分の `BETTER_AUTH_SECRET` で署名を確かめるので、secret を知らない Worker には通らない(`scripts/owner-cookie.test.mjs`)。

```sh
# 公開済みのスライドを 2 つ作り、作者の cookie を表示する
SLIDE_DEMO_DECK=try-static SLIDE_PERSIST_TO="$STATE" \
  node scripts/demo-citations.mjs scripts/fixtures/verify-slide/static http://localhost:8811

# 自分のスライドに、新しい版を足す
SLIDE_ID=try-static SLIDE_OWNER_COOKIE="$COOKIE" \
  node scripts/upload.mjs scripts/fixtures/verify-slide/static http://localhost:8811

# 受け取りの経路を確かめる
SLIDE_PERSIST_TO="$STATE" node scripts/verify-upload.mjs http://localhost:8811
```

## PR の分け方

1. この文書(#246)。
2. テスト名の ID の付け替え(#247)。
3. 受け取りの作り替え(#248)。
4. 新しいスライドの開始と URL の名前の決め方。
5. ブラウザの送り手(HTML 1 ファイル)。
6. zip。
7. 未ログインの預かり。
8. 差し替えと、URL の名前の変更。

## GitHub 連携を取り除く作業で片づけたもの

- `repository_bindings`、`POST /my/slides/connect`(404 になる。F22-AC29)、連携の認可(`src/auth/` の `bind`)。
- `decks.publication_mode`、`author_revision`、`ci_run_id`、`ci_run_attempt`、`deployments.publish_intent`、`start_revision` と、リポジトリに従う公開の遷移(`decideCi` など)。公開の状態は、作者が押したときだけ変わる(F02-AC62、F02-AC7)。
- `action.yml`、アップロードの確認用の workflow(F22-AC30)、F01 の手順と設計の文書。

`cloudflare.config.ts` の `OIDC_AUDIENCE` は、どのコードも読まなくなったので、依頼者の判断で消した。

受け取りの確定のあとの自動の公開をやめたので、それを行っていた `src/publication/ci.ts` と、開始の本文の `publication` を読む `src/publication/intent.ts` は、PR 3 で消した。版を commit で呼んでいた画面は、出どころと deployment の ID で呼んでいた(F22-AC28)。その表示は、第一スコープの見直しで作者向けの画面から外した(F02-AC8)。
