# 利用者向け HTML の経路台帳

基準は `30629c44940557593e7224f58bb53f32ceb8cc0f`。ホストの振り分けは `src/app/routes.tsx` の dispatch が行う。以下の経路は管理ホストに属する。テスト欄は移行後にも検証する入口を示す。

共通ヘッダー・フッターは JSX で描画する。トップの静的文書と共通 SSR 文書は AccountMenu を読み込み、ログイン導線か、通知・アカウントのメニューを、前に覚えた状態で最初の描画から表示し、セッションの確認後に直す。ログイン、通知、サインアウトと旧文書との互換性は `src/site/account-link.browser.test.ts` で検証する。

| 経路 | 利用者・表示条件 | 現在の描画・操作 | 移行先 | 検証 |
| --- | --- | --- | --- | --- |
| / | 匿名、会員、保守告知、ja/en。言語別 SSG に閲覧者情報を合成 | src/routes/index.get.ts、homeContent、共通 CSS | U06〜U09。中身の全部を SSR し、匿名 HTML のみ共有 | src/site/home-content.test.ts、src/site/home-routes.test.ts、src/site/home-page.browser.test.ts |
| /@コミュニティ/edit | 管理者は編集、その他は 404。保存時には入力エラー・競合も表示 | handle-routes → showCommunityEdit → editPageBody、管理者・モデレーターパネル、AccountPicker | U01・U02。共通 CSS、管理者認可後の JSX、選択・任命・解除 | src/communities/edit.test.ts、src/site/account-picker.browser.test.tsx |
| /help | 保守中も利用可能。登録方式と言語で記事集合が変わる | helpEntryPage、検索フォーム | U10・U11。固定部分をビルドし、設定・言語を入口で選択 | src/help/routes.test.ts |
| /help?q=検索語 | 空の検索は入口、有効な検索語は結果ページ。結果に noindex | helpSearchPage、検索結果と該当なし表示 | U11。検索語と結果に応じて描画 | src/help/help.browser.test.ts |
| /help/bot | Bot の説明。目的別ページより先に照合 | helpBotPage、専用 CSP | U10・U11。固有 URL とポリシーを維持 | src/help/routes.test.ts |
| /help/:aim | 目的が無効なら 404 | helpAimPage、言語・登録方式別の目次 | U10・U11。共通 CSS と固定本文 | src/help/routes.test.ts |
| /help/:aim/:slug | 現在のカタログに記事がなければ 404 | helpArticlePage、閲覧計測 | U10・U11。記事と計測を維持 | src/help/help.browser.test.ts |
| /notifications | 会員の直近50件、匿名は 401 | notificationsBody と renderPage。開くと既読処理 | U12。認証後に個人用 HTML を返す | src/routes/notifications/notifications.test.ts |
| /events/:id | 公開中の発表がある回はリンクページへ 301、それ以外は 404 | events/routes の旧 URL。成功時の文書は遷移先で描画 | U11。F45-AC9 の互換経路 | リンクページへの Location と不存在時の応答 |
| /@コミュニティ | 公開。読者に応じて資料と件数を絞り、管理者・モデレーターに追加導線を出す | handle-routes → communityPage。内部・外部資料をリンクごとに集約 | 共通 JSX 文書・ProfileTabs・共通表紙、掲載の編集権限、重複除外 | src/communities/community.browser.test.ts |
| /@コミュニティ/slides | 読者条件を満たす資料 | 同じ handle-routes の slides タブ | 共通 JSX 文書・ProfileTabs・共通グリッドと読者フィルター | src/communities/community.browser.test.ts |
| /@コミュニティ/followers?page=N | 読者から見えるフォロワー。不正なページは 404 | handle-routes、人数とページング | 共通 JSX 文書・ProfileTabs・ページ付き URL と件数を維持 | src/communities/routes.test.ts |
| /login | 未ログインは登録方式・受付状態に応じた入口。登録途中は /welcome、登録済みは復帰先に 303 | loginPage、メール・Turnstile | U12。認証サービスへの送信、戻り先と下書きの引継ぎ | src/routes/login/ |
| /welcome | 初回認証後に登録を完了。ログイン前と登録済みはそれぞれ 303 | welcomePage、登録停止とフォームエラー | U12。通常フォームと同意の検証 | src/routes/welcome/ |
| /settings、/settings/profile、/settings/notifications、/settings/language、/settings/blocks、/settings/agents、/settings/export、/settings/account | 本人のみ。匿名は 401 | settingsPage(1 項目 1 ページ)、プロフィール・画像・端末の更新結果 | U12。入力エラー時に入力値を保持 | src/routes/settings/ の `*.get.ts` |
| /start | トップへ 303 | start-routes。HTML は遷移先で描画 | U06。既存の入口を維持 | src/site/start-routes.test.ts |

## 運営ホスト

Access を通った運営者だけが利用できる。Access の未設定・拒否は 404。変更フォームでは送信元を照合する。運営画面の CSP と同一オリジンの範囲は U12 で維持する。

| 経路 | 現在の描画と返却形式 | 検証 |
| --- | --- | --- |
| / | operatorHome。通報、取り下げ、利用停止、招待、コミュニティなどの一覧と操作結果 | src/operator/routes.test.ts、src/operator/takedowns.browser.test.ts |
| /operations | operationsPage。告知や保守などの状態を合成し、告知フォームのエラーでも同じ文書を描画 | src/operator/places.browser.test.ts |
| /metrics | metricsPage。運営者向けの週別集計 | src/operator/metrics-page.integration.test.ts |
| /metrics.csv | 同じ集計を CSV でダウンロード | src/operator/metrics-routes.ts |
| /robots.txt | クローラー向けテキスト。Access 照合前に応答 | src/operator/routes.test.ts |

## 個人プロフィール・共有・埋め込み

管理ホストの /@ 以下は share/routes のワイルドカードが受け、share/path の解析結果とハンドルの所有者で描画を選ぶ。プロフィールの予約名は資料 slug より先に判定する。大小文字・エンコード・末尾のスラッシュ・ページ番号の先頭ゼロは正規表記に揃える。

| 経路 | 利用者・状態と現行の描画 | 移行単位・確認 |
| --- | --- | --- |
| /@作者 | 共通 JSX のプロフィール、6 タブ、公開資料カード。読者別の通常フォローフォームと、共通の details[data-menu] を使うブロックメニュー | U11。`src/share/list-pages.test.ts`、`src/profile/profile.browser.test.ts`、`src/site/narrow.browser.test.ts` |
| /@作者/following、/@作者/followers | 読者別の人物一覧を JSX で表示。最新の 50 人ずつを通常リンクで改ページ | U11。`src/follows/people-routes.test.ts`、`src/site/narrow.browser.test.ts` |
| /@作者/citing、/@作者/cited | 公開中の引用ペアを JSX で表示。資料・作者・相手の資料名・引用日、読者別の件数とページ移動 | U11。`src/citations/profile-routes.test.ts`、`src/profile/profile-lists.browser.test.ts` |
| /@作者/communities | 作者が参加・管理しているコミュニティを JSX で表示。管理者の鍵、最新資料、読者のフォロー操作を共有 CSS で描画 | U11。`src/profile/communities-tab.test.ts`、`src/profile/profile-lists.browser.test.ts` |
| /@作者/:slug | 公開版・公開記事・関連資料を合成。作者下見や公開停止時は権限に応じて表示が変わる | U03〜U05。src/share/viewer.test.ts、src/share/viewer-preview.test.ts |
| /@作者/:slug/:page | 同じ viewer で指定ページを開く。番号は1〜9999、正規 URL とページ画像を選択 | U03・U05。src/share/path.pure.test.ts、src/share/viewer.browser.test.ts |
| /embed/@作者/:slug とページ付き URL | embed/routes が共有パスを解析。埋め込み用の独立文書と CSP | U12。F25 と通常 viewer の隔離を維持 |
| /link、/link/* | リンク先を正規化し、読者から見える内部資料と掲載中の外部資料を合成 | U11。src/links/link-page.browser.test.ts |
| /@作者/配布元ホスト/資料のパス | 登録された外部スライドの公開画面。公開中だけ表示し、下書きと公開停止中は作者にだけ帯つきで表示する。別の綴りは正規 URL へ転送 | src/share/handle-dispatch.test.ts、src/drops/drop.browser.test.ts |
| /view、/view/* | external-document-routes が正規 URL を解決し、掲載の可視性を確認して外部 viewer を描画 | U11。F46-AC42〜48 |
| /embed/external-talk/:id | 外部資料を埋め込む独立文書。初回の iframe と出典リンクは JSX、簡易表示と前後操作は ExternalPlayerControls。掲載状態を確認 | U12。src/communities/external-viewer-routes.test.ts |

### 資料カードの操作

トップ、コミュニティの各回、リンク集、外部資料の関連欄の内部カードは `CompactSlideCover` を使う。マウスの位置に応じ、指しているページ画像だけを読み、離脱・ウィンドウのフォーカス喪失・部品の破棄で表紙に戻る。タッチ・Enter・JavaScript 無効時の行き先は初回 HTML の通常リンクである。外部カードは掲載元が指定した題名・発表者と遅延読込の表紙を表示し、ページ画像を要求しない。`src/site/home-flip.browser.test.ts` と `src/site/home-page.browser.test.ts` で確認する。

個人プロフィール・コミュニティの「スライド」タブと引用先の一覧には通常サイズの表紙がある。既存の題名、代替表示、作者・公開状態を維持する。旧 HTML の `data-slide-preview` は固定配布の `/share.js` が引き続き処理する。新しい表紙はこの印を出さない。

## 作者・読者の操作

以下は管理ホストの経路。U12 でフォーム送信・権限エラー・入力値の再表示を、各操作の単位で共通レイアウトに移す。

| 経路 | 現在の入口・確認する操作 |
| --- | --- |
| /my/slides | decks/routes の作者用一覧。/my/slides/new はここへ 303 |
| /my/slides/:deck | decks/routes の資料管理。版・slug・関連リンク・公開の変更を同じ資料に反映する |
| /my/slides/:deck/article | articles/routes の記事編集。下書きとプレビュー、編集中に離れる確認を維持する |
| /uploads/:id | app/routes の statusPage。受け取りの進行状況、no-store |
| /oauth/authorize | 同意画面と失敗文書。未認証時にログインを経由し、信頼できる要求だけで許可先を表示する |
| /reports/new、/reports/external/:id | reports/routes と external-routes の通報フォーム。外部掲載では対象の公開状態を読み直し、受領後も対象を表示する |
| /mutes/new、/blocks/new、/follows/new | mutes・blocks・follows の確認フォーム。対象と閲覧者の状態を確認して通常の POST で反映する |
| /my/communities | manage-routes の管理一覧。未認証時はログイン導線 |
| /my/activity | 自分がしたことの、日ごとの並び(`src/activity/`)。種類と言葉の絞り込み、マーカー、続きの読み込み(`GET /api/activity/days`) |
| /communities/:id/external-talks/new | external-talk-routes の掲載先への追加。編集権限と戻り先を維持する |
| /communities/:id/external-talks/:talk/edit、同 /remove | 同じ掲載を編集・削除するフォーム。他のコミュニティの掲載は対象外 |

## フォーム送信で文書を返す入口

通常のフォーム送信では、入力やセッションの状態によって、送信した URL で HTML 文書を描画する。GET と同じレイアウト・CSS・部品を使う場合も、それぞれのメソッドで確かめる。以下は運営と明記した行を除き管理ホストの POST。

| 経路 | 再表示する文書・確認する状態 | 担当・照合先 |
| --- | --- | --- |
| /communities/:id/edit | 編集中のフォームを 200、入力不正を 400、リンク競合を 409 で描画。保存成功は編集画面へ 303 | U01・U02、src/routes/communities/[id]/edit.post.ts |
| /communities/:id/logo、/cover（同じ ID 配下）、それぞれの /remove、/communities/:id/delete | 画像が不適切な場合と削除を拒んだ場合は編集フォームを再表示。管理権限がない場合は 404 文書 | U01・U12、src/routes/communities/[id]/[image]/、src/routes/communities/[id]/delete.post.ts |
| /communities/:id/admins、同 /:user/remove | 管理権限がない場合の 404 文書。操作結果は 303 の遷移先に表示 | U02、src/routes/communities/[id]/admins/ |
| /communities/new、/communities/:id/external-talks/new、/communities/:id/external-talks/:talk/edit | 作成・掲載・編集で入力値や競合をフォームに表示 | U12、src/routes/communities/new.post.ts、src/routes/communities/[id]/external-talks/ |
| /login、/login/code、/welcome | メール送信後のコード入力、コードの誤り・回数制限、登録情報の不備やハンドルの競合 | U12、src/routes/login/、src/routes/welcome/ |
| /settings/profile、/settings/picture、/settings/picture/remove、/settings/agents/:id/revoke、/account/delete | 本人のセッション、入力不正時の設定・退会画面、未認証時の案内を各経路で確認 | U12、src/routes/settings/profile.post.ts、src/routes/settings/picture/index.post.ts、src/routes/settings/picture/remove.post.ts、src/routes/settings/agents/[id]/revoke.post.ts、src/routes/account/delete.post.ts |
| /my/slides/:deck/slug、同 /links、/links/kinds、/links/:link/delete、/delete、/publication | slug・リンク・削除の対象や入力に応じたエラー文書。公開フォームでは未認証の案内と公開結果の復帰先を確認 | U12、src/routes/my/slides/[deck]/slug.post.ts、src/routes/my/slides/[deck]/links/、src/routes/my/slides/[deck]/delete.post.ts、src/routes/my/slides/[deck]/publication.post.ts |
| /my/slides/:deck/article、同 /article/publication | 下書きの表示、viewer プレビュー、競合や空の記事。/article/render は HTML 断片、/article/autosave は JSON | U12、src/routes/my/slides/[deck]/article/ |
| /oauth/authorize | 要求を再検証し、未信頼の要求は失敗文書、セッション切れは 401 の案内を表示 | U12、src/routes/oauth/authorize.get.ts、src/routes/oauth/authorize.post.ts |
| /reports、/reports/external/:id、/blocks、/mutes、/follows、/follows/:handle/release | 通報の入力エラー・受付と、未認証で送信した場合の案内。フォームと JSON の応答を区別する | U12、src/routes/reports/new.get.ts、src/routes/reports/external/[id].get.ts、各操作の routes.ts |
| 運営 /operations/maintenance | 告知の入力が不正なときは入力値を残して operationsPage を 400 で返す。保存成功は 303 | U12、src/maintenance/notice-routes.ts |

## 作者配信とオフライン

| ホスト・経路 | 応答と移行先 |
| --- | --- |
| 作者版ホストの任意パス | preview/content-routes が配信可否を判断し、作者の HTML と付随ファイルを返す。U12 の隔離例外。サービスの CSS を入れない |
| 作者版ホスト /_preview/launch | POST で作者プレビューを開始する。通常の公開閲覧と別の認可契約を維持する |
| 管理ホスト /_offline/evict | same-origin または same-site の所定のフレーム内だけ、保存済み版の消去用文書を返す。直リンクは 404。U12、F37 |
| 作者版ホスト /_preview/evict | 消去用 iframe 文書。Fetch Metadata と nonce 付き CSP。U12、F37 |
| 作者版ホスト /_preview/sw.js、/_preview/offline.js | 保存済み版に対応する Service Worker とクライアントスクリプト。U12、F37 |
| 管理ホスト /oembed、/covers/:file、/covers/:deployment/:file、/avatars/:userId | oEmbed データ、公開版の表紙・ページ画像、プロフィール画像。U05・U10 で可視性と配信ヘッダーを確認する |
| 管理ホスト /@作者/:slug とページ付き URL のオフライン再訪 | 管理側 Service Worker が保存済み viewer 用 HTML を返す。作者版ホストの保存と併せて、回線を切って再訪する。U12、src/offline/viewer-routes.test.ts |
| 管理ホスト /communities/:id/logo、同 /cover、/covers/external-talk/:id | GET はコミュニティ画像・外部資料の表紙。文書へのスタイル適用と分けて配信を検証する |
| 管理ホスト /communities/:id/external-talks/new/preview | 編集者が追加する内部資料のタイトルと作者を返す JSON。外部資料追加フォームから利用する |

### 隔離された文書と保存済み版

- ブログ用の埋め込み文書は、標準・コンパクトとも、管理ホストの専用 CSS とスライドの iframe を使う。ヘッダー、ログイン照会、フォームは持たない。投稿ファイルは版 origin に置き、標準表示だけに題名・作者と viewer へのリンクを出す。埋め込み先、CSP、キーボードとタッチ操作は `src/embed/embed.browser.test.ts` で確認する。
- 期限切れの作者プレビューは版 origin で開き直し先を案内する。そのホストのファイル名は投稿者のものなので、案内の CSS は文書自身に含める。`/_preview/launch` の成功応答は版への移動だけを持ち、利用できないフレームは nonce 付きスクリプトで親の viewer に理由を伝える。公開可否とセッション期限は `src/preview/launch.test.ts`、`src/preview/host.test.ts` が検証する。
- オフラインの viewer は読者ごとのオンライン本文を保存せず、資料の iframe、保存版の案内、再読込ボタンを含む専用文書を保存する。CSS をその文書に含めてあるため、再訪時にネットワークや新しいハッシュ資産を必要としない。管理側と版側の Service Worker は、自分の origin の Cache API を扱う。消去用 iframe は、必要な origin のストレージを消すために Fetch Metadata と許可した親を確かめる。`src/offline/viewer-offline.browser.test.ts` と `src/offline/version-offline.browser.test.ts` が、通信遮断、公開停止後の消去、期限切れと直アクセスを検証する。


## 固定ページ・共通エラー

| ホスト・経路 | 現行の表示と移行先 | 照合先 |
| --- | --- | --- |
| 管理 /terms、/privacy、/privacy/external | 法的文書を legalPage で表示。ja/en と保守時の公開を維持し、U10・U11 で固定本文を配信 | src/site/legal-pages.test.ts、F34 |
| 管理 /contact | 問い合わせ先。ヘルプから来た場合に記事を記録するため、入口で参照元を読む | src/site/legal-pages.test.ts、F40-AC13 |
| 管理 /goodbye | 退会後の文書。アカウント削除フォームから 303 で到達 | src/site/goodbye-page.ts、U12 |
| 管理 /communities | 読者向けの新着コミュニティ一覧。トップの「コミュニティ」とは別にページを開ける | U11、F30-AC47・99 |
| 管理 /communities/new | 新規コミュニティの入力とエラー表示。リンク先を持ち込む場合もある | U12、src/communities/routes.test.ts |
| 管理の未登録経路、例外を返す既存経路 | 404・サーバーエラーは app.notFound・onError が処理し計測。停止中の本人は専用 HTML を 403 で返す。API の停止応答は JSON | U12、F40-AC14、src/share/suspensions.test.ts |
| 管理の保守対象経路 | 保守ミドルウェアが通常経路の手前で応答。法的文書・問い合わせ・ヘルプは先に登録されており閲覧可能 | U12、F38、src/app/routes.tsx |
| 運営 /maintenance/entrance、管理 /maintenance/enter | 保守中の運営者用入口。運営側で認可後に管理側へ転送し、管理側では許可された場合にトップへ移動。不正な管理側の要求には保守応答を返す | U12、src/maintenance/entrance.test.ts |
| 管理 /robots.txt | 保守中にもクローラー向けテキストを返す | U10、src/app/routes.tsx |

## 設計基準から引き継ぐ判断

- #94 の言語別 SSG は比較元。U06 では F44-AC35・36 を適用する。初回合計は F44-AC12、追加・失敗時の表示は F44-AC13・14 に従う。
- #291 の Router を継続する。ポリシーの異なる文書へ移る挙動は src/site/router-policy.ts と比較測定で確認した。
- #815 の共通表紙と #816 の余白を引き継ぐ。F44-AC27〜30、F03-AC209〜210、F46-AC38・42〜48・59 が対象。公開記事内のページ画像を扱う #495 は別作業。
- 費用の比較には[規模と費用の見積もり](scale-cost.md)の COST-AC8〜10 を使う。リリース担当が公開後に匿名 HTML の HIT、Worker CPU、D1 読取行を確認する。
