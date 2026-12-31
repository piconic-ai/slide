# 外への通信

Worker が、他人の選んだ宛先へ通信すると、Worker からしか届かない場所に向けられることがある(SSRF)。はてなブログでは、外部の URL を取りに行く機能の守りに抜け道があり、そこから社内の、認証のないページに届き、URL に入っていたセッションが漏れた([はてなの報告](https://hatena-announce.hatenastaff.com/entry/2026/12/11/163000)、2026-12-11)。この文書は、slide がどこへ通信するか、外部の URL を取りに行く口をどう守るか、その守りが何を前提にしているかを書く。

## 通信してよいファイル

自分で通信を始めてよいファイルは、`scripts/outbound.test.mjs` の `RECORDED` に載せたものだけである。一覧が正本で、ファイルごとに、どこで動くか(Worker かブラウザか)と、行き先を書く。一覧に無いファイルが通信を始めると、CI の `pnpm test:coverage` が落ちる(D-02)。

- 一覧に足すことは、判断である。行き先が固定か、外部の URL を取りに行く口(下)を通るかを書く。利用者が選んだ宛先へ、口を通さずに通信するファイルは足さない。
- `scripts/outbound.mjs` が、TypeScript の parser で次のものを探す。グローバルの `fetch` の呼び出しと、値としての受け渡し(`send = fetch`、`{ fetch }`)、`globalThis.fetch`・`self.fetch`・`window.fetch`、`createRemoteJWKSet`(jose が鍵を取りに行く)、`cloudflare:sockets`。binding や entrypoint の `fetch`(`env.ASSETS.fetch`、`async fetch(request)`)は Worker の中で閉じるので、数えない。
- 対象は `src/`、`watcher/src/` と、`components/` の `'use client'` のないファイルである。`'use client'` の部品は、読者のブラウザで同じ origin に通信するだけなので、見ない。
- `scripts/` の、手元で動かす script は対象にしない。依頼者が動かす `scripts/db-export-remote.mjs` は、Cloudflare の API(`https://api.cloudflare.com/client/v4/accounts/<account>/d1/database/<ID>/export`)と、その応答が返す署名つきの https の URL にだけ通信する(リダイレクトは辿らず、断る)。行き先は、script の冒頭に書いてある。

網の目は粗い。次のことは、レビューで確かめる。

- 見つけられないもの: 別名を通した呼び出し(`const scope = self as Scope; scope.fetch(...)`)、動的な読み込み、jose 以外のライブラリの中で起きる通信。
- 一覧に載るのはファイルで、行き先ではない。載っているファイルに、新しい行き先を足しても落ちない。
- 自分で `function fetch` を宣言したファイル(Worker の入口の `src/app/routes.tsx`)では、素の `fetch(...)` はその関数を呼ぶので、数えない。そこでグローバルの `fetch` を使うには `globalThis.fetch` と書くことになり、それは数える。
- binding を通した通信は数えない。ほとんどは Worker の中で閉じるが、Browser Rendering(`env.BROWSER`)と Workers AI(`env.AI`)は別である(下)。

スライドの並ぶページと、公開した記事のあるスライドのページでは、ブラウザーの `src/share/translated-image-client.ts` が、原文の画像のパスから検証した版 ID(記事に貼った別のスライドでは、ページの番号も)だけを使い、同じ origin の `/covers/small/<幅>/<ja|en>/<版 ID>.webp`(縮めていない表紙では `/covers/<ja|en>/<版 ID>.jpg`、ページでは `/covers/<ja|en>/<版 ID>/<番号>.jpg`)を GET する。200 のときだけ同じ URL を画像として読み込む。作者指定の URL や外部の URL には送らない（F50-AC295、F50-AC319）。

### Browser Rendering

表紙とページの画像は、`src/covers/serve-routes.ts` が Browser Rendering で作者のデッキを開いて撮る。開くのはその版の配信元のアドレスだけだが、配信の CSP(`src/preview/content-routes.ts` の `contentPolicy`)は、デッキの通信先を制限しない。デッキは CDN・フォント・外部の画像を読むためである。そのため、撮影の間、作者のデッキは Cloudflare のブラウザから任意の URL へ通信できる。

撮影の間は request interception で、写り方に関わらない通信を断る(F05-AC25、判断は `src/covers/shot.ts` の `shotRequestAllowed`)。

- GET と HEAD 以外の要求。ただし、GET と HEAD のための CORS の事前確認(`OPTIONS`)は送る。送らないと、ヘッダーを付けた外部への GET が出ない。
- 配信元以外へのページ全体の移動。iframe の中の移動は通す。
- IP アドレスを直接書いた宛先と `localhost`(配信元自身は除く。ローカルの起動では、配信元が `http://d-<deployment ID>.localhost:8787` になる)。

残るもの:

- 任意の公開 URL への GET は、Cloudflare のブラウザから出る。届く先は、クローラーと同じく誰でも開ける場所である。ブラウザは Cookie を持たない。運営者用ホストは Access で守られる。
- 名前で書いた宛先は、DNS を引いた先のアドレスを確かめない(ブラウザの中の通信は、Browser Rendering が Cloudflare の網から出す)。
- WebSocket など、request interception に現れない通信は断れない。

### Workers AI

ページをまとめて訳すときは、`src/share/viewer-translation-stream-client.ts` がブラウザーから同じ origin の `/api/public/translations/:handle/:slug/stream` に POST する。本文に訳す言語 `target` と各ページの番号・原文 `pages` を入れ、URL に原文を入れない。応答は SSE で届いたページから読む。

スライドの一覧と、記事に貼った別のスライドのページでは、`src/share/list-title-translation-client.ts` がブラウザから同じ origin の `/api/public/translations/titles` に、訳す言語と画面に近いスライドの handle、slug、原題をまとめて POST する。

[スライドを、読者の言語で読む](../features/f50-auto-translation.md)(F50)は、公開スライドの各ページの文字、題名、説明、公開した記事の本文を Workers AI（`env.AI`）に送って訳す。呼ぶのは `src/translations/workers-ai-client.ts` だけで、binding は引数で受ける。集まりの名前(イベントの題名とコミュニティの名前)と、コミュニティの紹介文も、同じ口で送る(`src/translations/words-shared-routes.ts`)。だれでも読めるページに出ている言葉だけを、ページを返したあとに Worker が送る。だれが開いたかは送らない。

- 送るものは、表示中・先読み・縦読みのページ、題名、説明、画面に近づいた公開記事の本文から取り出した文の列と、訳す言語である。作者や読者の識別情報は別の項目として送らない。文自体に名前などが含まれることはある。
- 送り先: Cloudflare のアカウントの Workers AI。運用の設定 `TRANSLATION_AI_GATEWAY` が決まっているときだけ、同じアカウントの AI Gateway を通す(通すときも、ゲートウェイのキャッシュとログは使わない設定で送る。[F50 の実装設計](f50-auto-translation.md#ゲートウェイ))。ほかの翻訳の事業者には送らない。
- 送る対象は、公開中で作者が自動翻訳を止めていないスライドを指す要求だけである。外部スライドと、公開していないスライドを指す要求は、何も送らない。一覧では、項目ごとに受け取った原文と現在の公開版の題名が完全に一致したときだけ、その公開版の題名を送る。viewer では、送られた文がそのスライドの中身かは確かめない(依頼者の決定。被害は、作者ごとの月の上限で抑える)ので、文の出どころは保証しない。受け取る量の上限(文の数、文字数、本文のバイト数)は、運用設定 `TRANSLATION_LIMITS` で決める。
- 同じ文の列・同じ言語・同じ翻訳の版の訳は D1 に保存し、次からは送らない。
- テストは、Workers AI に接続しない(`src/test-platform.ts`)。

## 外部の URL を取りに行く口

作者やコミュニティが登録した URL を読むのは、`src/communities/external-oembed-client.ts` だけである(外部のスライドの登録、表紙とその画像、題名と説明、プレーヤーの検出、枠に入れてよいかの確認、所有の確認)。どの読み取りも、宛先を 1 つずつ次の順で確かめる。

1. `publicEmbedUrl`(`src/communities/external-oembed.ts`): `https` だけを受け付ける。`http` を受け付けるのは、`http` で登録した URL を読むときと、枠に入れてよいかを確かめるとき(`discoverFrameRefusal`。リダイレクト先の `http` も追う)である。ユーザー情報、ポートの指定、IP アドレスの直書き、`.local`・`.internal` などの私的な名前を断る。サービス自身のホスト(`serviceOrigins`。公開サイト、作者のファイルの配信元、運営者用ホスト)と、そのサブドメインを断る(F47-AC60)。
2. `publicAddress`: 名前を DNS で引き、得たアドレスが**すべて**インターネットで使われる unicast(IPv6 は `2000::/3`)でなければ断る。
3. リダイレクトは自動で追わない(`redirect: 'manual'`)。`Location` の宛先を、1 からやり直して確かめる。3 回までに限る。
4. 時間は 4 秒、本文は HTML が 128 KiB、oEmbed が 64 KiB までに限る。表紙の画像(`readExternalImage`)だけは、10 秒、10 MiB までにする。2026 年 12 月に使われていた、いちばん重い表紙が 1.7 MB だったためである。
5. 応答をそのまま返さない。使うのは、表紙の画像の URL、題名、説明、プレーヤーの URL、枠を断る見出しだけで、画像の URL とプレーヤーの URL も、1 と 2 で確かめ直す。表紙の画像は、先頭のバイトが JPEG、PNG、GIF、WebP のものだけを、Cloudflare Images で WebP に作り直して返す([一覧に並べる、縮めた表紙](f03-sharing.md#一覧に並べる縮めた表紙))。元のバイトは、読者に返さない。

### 守りの前提と、残る隙

- **通信路は、Workers のグローバルの `fetch` である。** 本番では、これはインターネットにしか出ない。Workers VPC や Tunnel のような内部への経路は、binding(`env.X.fetch()`)としてしか使えないので、この口からは届かない。内部への binding を足すときも、この口に渡さない。通信路を変えるときは、この前提から見直す。
- **DNS の検査と、接続は別々に名前を引く。** 2 で確かめたアドレスと、`fetch` が実際につなぐアドレスが同じである保証はない(DNS rebinding)。本番には、届いて困る内部の宛先がないので、受け入れている。
- **ローカルの起動では、通信が開発機から出る。** 開発機の LAN やループバックには届きうるので、ローカルで知らない人の URL を登録しない。読者がビューアーを開いたときのプレーヤーの検出は、本番でしか外部の HTML に問い合わせない(`process.env.NODE_ENV`)。

## 内部から来たことを信用しない

はてなの件で漏れたのは、「内部からなら認証なしで見られる」ページだった。slide では、どの経路も、通信の出どころで人を信用しない。

- 運営者用ホストは、Cloudflare Access の手前の守りに加えて、アプリ自身が Access の JWT を検証する(`src/operator/access.ts`)。
- `https://cover-shots.internal` などの `.internal` のアドレスは、Workers の cache の鍵に使う名前で、通信先ではない。
- 外部の URL を取りに行く口は、サービス自身のホストを断る(上の 1)。

## URL に載る秘密

URL は、ブラウザの履歴、途中の機器のログ、Cloudflare のログに残りうる。ログインのコードは本文で送り、session は Cookie に置くので、URL に載らない。URL に載る値と、その扱いは次のとおりである。

| 値 | 有効な間 | 文書 |
| --- | --- | --- |
| AI エージェントがファイルを取り出す URL(`/mcp/files/<値>`) | 1 時間、1 ファイル、接続の取り消しですぐ切れる | [AI エージェントからの書き出しの実装設計](f35-agent-export.md#ログに残さないものf35-ac41) |
| メンテナンス中の運営の入口の値(`?t=`) | 60 秒 | [メンテナンスの実装設計](maintenance.md) |
| Discord の webhook の URL(行き先。traces に残りうる) | 取り消すまで | [AI エージェントからの書き出しの実装設計](f35-agent-export.md#残るリスクコードでは直せないもの) |

Workers Logs の呼び出しの記録と traces(`cloudflare.config.ts` の `observability`)は、止めない(2026-12-11 に決めた)。アラートが来たあとの原因の調査に使うためである([通知の仕組み](alerts.md))。上の表の値は、どれも Workers Logs と traces に残りうる前提で扱う。AI エージェントの URL とメンテナンスの値は、すぐ切れる。webhook の URL は取り消すまで切れないが、記録を読めるのは Cloudflare のアカウントに入れる人(いまは運営者 1 人)だけである。次のときに、traces を止めるか、webhook を作り直すかを見直す。

- アカウントに人を足すとき。
- Logpush などで、記録をサービスの外へ送るとき。
- webhook の URL が漏れた疑いが出たとき([作り直す手順](alerts-runbook.md#discord-webhook-の-url-が記録に残ったとき))。

URL に新しい秘密を載せるときは、上の表に足し、有効な間を短くし、使ったあとすぐ別のアドレスへ送る。
