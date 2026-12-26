# 読める HTML を先に返すフロントエンド設計

公開資料を初めて開いた人は、JS や引用 API の応答を待たずに内容を読める。トップを開いた人は最初の HTML から新着を選べる。管理者は同じ見た目・キーボード操作の部品でアカウントを選び、変更結果を確認できる。この3つを全画面の設計基準にする。

## 現在地と引き継ぐ動作

対象は [設計基準のソース](https://github.com/piconic-ai/slide/tree/cc30a3bf0e221f2dbf6ae0511624c3901bb1085f)。以下のパスはそのツリーのルートからの相対パス。

| 入口・実装 | 基準時点の動作 | 移行で変えること |
| --- | --- | --- |
| `src/site/shell.ts`、`src/decks/pages.ts`、`src/app/renderer-page.tsx` | Hono HTML の枠と JSX の枠が併存。共通スクリプト、CSP、CSS の読み込み経路も違う | Hono JSX の共通枠から BarefootJS の生成物と UnoCSS を配信 |
| `src/site/router-client.ts` | BarefootJS Router が本文領域を交換し、CSP が合わない遷移は文書全体を読み込む | 既存 Router を維持し、部品の初期化・破棄を一元化 |
| `components/AccountPicker.tsx`、`src/site/account-picker-page.tsx`、`src/routes/communities/[id]/moderators/` | 選択は signal、検索は直接 fetch、任命はフォーム POST と 303。埋め込み側に専用 CSS | **最初の縦切り**。同じ操作を JSX・UnoCSS・query・mutation で提供 |
| `src/share/answer-shared-routes.ts`、`src/share/viewer-parts-store.ts`、`src/articles/viewer-article.ts` | 公開 viewer は記事・引用・同じ回の資料などを合成。引用カードと他の発表の重複排除には依存関係がある | 本文は SSR。引用と重複排除に必要な後続欄を読者の近くで取得 |
| `scripts/home-ssg.mjs`、`src/routes/index.get.ts`、`src/routes/api/public/slides.get.ts`、`components/HomeTabs.tsx`・`HomeTimeline.tsx` | 言語別 SSG の枠と後読み。/ は利用者マーク、保守表示、CSP、言語、ETag を扱う。現行の匿名一覧 API は短い public キャッシュ | トップを例外とし、先頭最大2件を SSR。匿名 HTML を共有、ログイン中は閲覧者用に合成 |
| `components/CompactSlideCover.tsx`、`components/CompactDeckCard.tsx`、`src/site/compact-deck-page.tsx`、`public/share.js` | #815 でトップとリンク集のサイト内資料が表紙を共用。クリック・Enter で viewer、マウスで先頭3ページをプレビュー | この部品を再利用し、手書きの UI イベントを BarefootJS に寄せる。旧ワイヤーのカード内 iframe に戻さない |
| `src/communities/community-page.tsx`、`src/links/link-page.ts`、`src/routes/view/*.get.ts` | 回の資料は内部・外部の順に同じグリッドに並ぶ。外部資料は公開中の掲載から簡易 viewer を開く | グリッド、表紙の代替表示、掲載単位の編集権限、外部 viewer の正規 URL を維持する（F46-AC37〜38・42〜47） |
| `cloudflare.config.ts`、`src/site/static-assets.test.ts`、`src/covers/cover-shared-routes.ts` | 管理・運営・作者のホストを分離するため Worker-first。ContentFiles、CoverShots、FacePictures は内部 Workers Cache 対応 | 認可の外に作者のファイルを出さず、サービス固有の静的経路だけを Assets 直配信へ |

内部カードの作者アイコンと、内部・外部 viewer の関連リンクにある X 投稿の埋め込み・表示失敗時の元リンクも引き継ぐ（F03-AC209〜210、F46-AC48）。

[静的トップの既存判断 #94](https://github.com/piconic-ai/slide/issues/94)、[Router #291](https://github.com/piconic-ai/slide/issues/291)、[共通表紙 #815](https://github.com/piconic-ai/slide/pull/815) を引き継ぐ。[記事内のページ画像の遅延読み込み #495](https://github.com/piconic-ai/slide/issues/495) は引用一覧とは異なる成果。既存 issue の受け入れ条件と照合する。

## 配信と所有者

| 応答 | 初回／後続 | 共有範囲と更新 |
| --- | --- | --- |
| UI のハッシュ付き JS・CSS・アイコン、固定ヘルプ本文 | Assets。固定 HTML は同じ JSX をビルド時に描画 | ハッシュ付きファイルは長期。固定 URL の HTML は再検証。言語選択や運営告知などのリクエスト依存部分は入口が担当 |
| 公開スライドと記事 | Hono JSX が題名、著者、説明、canonical、OG、viewer 枠、公開記事本文を SSR。記事は現行の viewer URL 内 | 入口で現行の公開状態・閲覧権限を解決。安定した公開本文を内部で再利用するなら公開版・記事改訂・言語・描画版で識別する。読者別の操作や下見を共有しない |
| 引用、関連する補足 | 引用は領域に近づいた時だけ createQuery。本文内で意味を持つリンクは初回 HTML に残す | 引用元・先の現在の可視性と読者条件を適用。非表示・空・取得失敗では引用の見出し、余白、エラー文、再試行 UI を表示しない。主要フィードの失敗時 UX は既存仕様を保つ |
| OGP とページ画像 | og:image の URL を SSR。要求時に認可し、版付き画像を既存の CoverShots 等から取得 | 公開版・ページ・生成器の版を区別。HIT は再撮影を省く。非公開化後の旧 URL や作者プレビューでも先に認可。作者指定の表紙、ページ画像失敗時の扱いを維持 |
| 認証・設定・購入条件のある情報・編集・運営 | Hono が認証・認可して SSR。対話は必要箇所だけ hydrate | 個人別の応答は private, no-store。フォームと JSON が同じ認可・入力検証・書き込み処理を通る |
| 作者の任意 HTML・埋め込み・オフライン保存 | 分離した配信元と既存 sandbox、CSP、Service Worker の契約に従う | サービス側の UnoCSS やブラウザー状態を流し込まない。オフラインで許される保存範囲とオンラインでの公開停止は個別に検証 |

### トップを開く一連の動作

1. 投稿枠と「すべて」「フォロー」を出し、最初は「すべて」。初回 HTML に閲覧できる新着を最大2件載せる。0件・1件も成立する。表紙サイズを予約し、先頭の画像を初期 HTML から取得できるようにする。題名に基づく accessible name、画像が読めない時の題名、作者、通常の href を持つ。JS 無効でも先頭の資料へ移動できる。
2. 先頭行と既存の安定ソートのカーソル（公開時刻・ハンドル・slug）を HomeTimeline に渡す。ハイドレーション後は必要分だけ読み、最初の合計は最大12件。表示済みの2件を取り直さず、ノード・フォーカスを保つ。ページ境界は既存の1件余分に読む方式で扱い、並行公開で重複させない。リンク集・人・コミュニティは従来の位置（2/4/10件目の後）へ。「もっと見る」でのみ続き最大100件。失敗したら既存カードを保ち、続きを再試行できる。
3. 「フォロー」の Query は選んだ時に起動する。未ログインと分かる場合はログイン導線。フォロー・解除成功時は表示中または次に開いたフォロー一覧を1回更新。タブ切替で URL を変えず、再訪は「すべて」。リンク集には手動で紐づけたサイト内資料と外部掲載がある。#815 の読者フィルター・重複除外・件数を適用する。

### 匿名 HTML の Workers Cache

- 公開側のゲートウェイが管理ホスト、GET/HEAD、言語、保守状態、認証・Cookie による個人化を判定。通常の匿名リクエストに限り、正規化した内部リクエストで匿名専用 entrypoint を呼ぶ。認証付き・下見・保守・Set-Cookie・エラーを共有経路から外す。ブラウザー側の外部 URL は再検証を通す。304 の条件にも言語、世代、利用者区分が効くこと。
- 内部 HTML のキーに言語、テンプレート／ビルド版、公開一覧の世代を含める。HIT では一覧取得・SSR を省く。入口で最新世代の確認は残るので費用を実測する。MISS で先頭2件を描画する。取得した世代と行が同じスナップショットを示すこと。途中更新を検出した生成結果を新世代に保存しない。
- 公開・再公開・取り下げ・削除・運営非表示・作者停止／復帰、ハンドル・表示名・表紙等、初回 HTML に使う値と順序に影響する書き込みを列挙し、表示の変更と世代の更新を同じトランザクションで確定する。複数経路（画面・MCP・運営・バッチ）からの変更も対象。古い内部キーに外から到達させない。現在の世代が確認できないときは共有 HIT を使わず、可視性を検証した通常応答へ戻す。TTL は古い生成物の回収用。非公開化の正しさを TTL に依存させない。
- ログイン中も UI の枠・CSS・JS・許可された表紙を使い回せる。「すべて」の著者の除外と引用件数、discover の人・コミュニティ・リンク集、フォロー関係には個人差がある。先頭2件もフィルター適用後に生成し、完成 HTML は private, no-store。共有 HTML を出してからブラウザーで隠す流れを作らない。

## CSS の配信

[CSS をビルドして配信する](frontend-css.md) に従う。TS／UnoCSS で宣言した固定スタイルはビルドで外部 CSS に出力し、初回 HTML の head から参照する。共通 CSS を基準に、画面別分割の有無は初訪・遷移・再訪の実測で決める。

## UI の契約

- ルートが公開状態・データ・HTTP を所有し、ページが Hono JSX で合成する。DOM が操作で変わる再利用部品は `components/` の BarefootJS TSX。コンパイル済み SSR と BfScripts をリクエスト単位で同じレイアウトから出し、必要な部品だけを hydrate する。UnoCSS は source と CLI の抽出対象を揃え、同一のトークン・生成 CSS を SSR と SSG で使う。CSS を配る同一サイトの必要な経路だけ CSP に許し、ページごとの既存制約を比較する。
- Router は実 href とブラウザー履歴を使い、本文交換・破棄・再接続は既存の仕組みに統合する。直リンク、戻る、修飾キー、別タブ、ファイル取得、外部リンク、CSP が違う画面の文書遷移を守る。
- createQuery は読み取り、createMutation は利用者による明示的な更新を担当する。SSR のデータは初期値に渡す。debounce 前や未選択タブに空クエリを送らない。入力変更・離脱後の古い応答を捨てる。mutation の成功で該当 Query を更新し、サーバーで CSRF・認可・競合・再試行を扱う。フォーム POST/303 が必要な既存経路には JSON 応答との共通処理を持たせる。クライアントの invalidation と Workers Cache の世代更新は別の仕組み。
- 公開 viewer の作者フォロー・ミュートだけは、[閲覧画面の送信処理](../../src/share/viewer-relationship-client.ts)で Fetch API を使う。`@barefootjs/client` 0.41.3 の `createMutation` は HTTP descriptor を受け、`HttpInit` に指定できるのは headers と credentials である。`sendRequest` は `response.ok` を成功として本文を返し、`createMutation` の破棄は書き戻しを止めるが通信には AbortSignal を渡さない。この viewer はブラウザーの `window.fetch` に `redirect: manual` を指定して POST の転送を止め、200 の JSON で保存状態が要求と一致したときだけ二つの操作を更新する。画面離脱で通信も中止する。[送信・競合の検証](../../src/share/viewer-relationship-client.test.ts)はリダイレクト、201、不正な値、画面離脱・破棄後の応答を扱い、[閲覧画面の実操作](../../src/share/viewer.browser.test.ts)は確認画面への移動先と読者別一覧を確かめる。
- PageShell／PageHeader、Avatar、FormField、選択カード、送信ボタン、CompactSlideCover を実際の利用箇所から共通化。同じ「取得失敗」でも、引用のような任意の情報は省き、任命のような利用者の操作は失敗と次の操作を伝える。
- AccountPicker は 300ms debounce、先頭 @ を許容、1〜2文字は完全一致、3文字以上は前方一致、最大10人。候補のアイコン・氏名・ハンドル、矢印／Enter・クリック、明示選択、別タブでプロフィール、入力変更時の選択解除、任命前後の権限を維持。IME と hydration 前の文字も保持する。

### 画面を追加するときの確認箇所

| 変更する操作 | 実装と確認方法 |
| --- | --- |
| 管理ホストに新しい画面、入力エラー、認証拒否を追加する | `src/site/service-page.tsx` に言語・タイトル・本文を渡す。HTTP のステータス、キャッシュ方針、CSP はルートで決める。`src/site/frame.test.ts` の初回 HTML の検査に対象の URL と権限を加え、CSS が本文より先に指定されていることを確かめる。 |
| 入力して候補を選び、保存する | `components/ModeratorPanel.tsx` と `src/routes/communities/[id]/moderators/` が実装例。入力中に前の応答を遅らせ、画面を離れる場合も試す。保存後は同じ画面で現在の値を読み、通常のフォームでもサーバーが同じ権限・競合を検査することを確かめる。 |
| 匿名トップの初回表示に使う値を変更する | `src/site/home-render-routes.ts` で生成する本文と、`src/site/home-cache-routes.ts` の共有条件を調べる。D1 の書き込み経路と世代を進めるタイミングは[匿名トップの世代管理](home-generation.md)に従う。 |
| 作者の HTML、埋め込み、保存済み資料を表示する | 配信元と CSP、iframe と Service Worker が交換するメッセージ、切断時に必要なファイルを経路ごとに確認する。[オフライン閲覧](f37-offline-reading.md)と[サービスの静的資産の配信と切り戻し](deploy.md#サービスの静的資産)に、既に開いた画面と旧版の扱いがある。 |

## 性能・検証・終了判断

代表ケースは匿名初訪・再訪、ログイン中に除外対象が先頭に来るケース、引用欄に近づく／離脱するケース、公開停止直後。基準 commit と変更後で同じデータ・端末幅・回線・反復条件を使い、TTFB、先頭表紙の表示時間（LCP 要素も記録）、転送 JS、Worker 起動と CPU、D1 読み取り行、R2 操作、画像生成回数、HIT 率を別々に記録する。実測していない本番値は未測定と記載。既存の `docs/dev/scale-cost.md` と `src/cost/per-use.test.ts` を起点に1,000閲覧相当に換算する。

| 層 | 判定すること |
| --- | --- |
| Pure / IR | 日付順・カーソル、可視性やキャッシュ可否の表、実 TSX のラベル・リンク・条件分岐・イベント結線。BarefootJS skill、bf search/docs/gen、debug graph/profile（静的差分と同じ操作シナリオの動的計測）を使う |
| HTTP・D1・R2 | JS 無効相当の初回 HTML、canonical/OG、304・Cookie・CSP、条件付き更新、引用の件数と重複、認可と世代競合。失敗時も正しい応答に落ちること |
| ブラウザー | IR が表せない hydration 前入力・IME・キーボード・フォーカス、戻る、IntersectionObserver、画像プレビュー、iframe 隔離、実際の JS/CSS 読み込み。無関係な E2E を増やさない |
| 実配信 | ローカルでは cacheable entrypoint の呼び分け・生成回数・キーを検証。実エッジの HIT と負荷、実機操作は既存の許可された環境で観測したものだけを記録し、本番確認はリリース担当へ分ける |

完了は [作業単位](frontend-migration-units.md) を終え、サイトの全 HTML 経路を台帳と照合し、最新 main の CI と代表動作の証拠が揃った時点。公開済みの API 契約、URL、ja/en、認可、SEO、隔離、アクセシビリティ、オフラインを移行前後で比較する。切り戻しは単位ごとの revert、共有キャッシュ障害は安全な SSR 経路へ。DB を変える場合は現行 Worker でも読める加算的な変更にし、旧 Worker で再度キャッシュを有効にする前にも世代の整合性を確かめる。
