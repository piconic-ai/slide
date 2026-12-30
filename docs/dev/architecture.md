# 設計の決まり

[開発方針](../../AGENTS.md)の「純粋関数を優先する」「純粋な処理と副作用を、ファイルで見分けられるようにする」を、層とテストの決まりとして具体化する。機械で検査できる規則の正本は、検査(`scripts/*.test.mjs`)と、その先頭のコメントにある。ここには、規則の理由と、検査が見ないものだけを書く。機能ごとの設計は `docs/dev/fNN-*.md`、作業の計画と進み具合は issue に置く。

## 層

機能ごとのディレクトリ(`src/decks/`、`src/share/` など)の中で、ファイル名が層を表す。層は、そのファイルが外の世界の何に触れてよいかを決める。アプリ全体の入口は `src/app/` にある(`routes.tsx` が app を組み立て、`worker-routes.ts` が Worker の入口)。

| 層 | ファイル名 | 役割 | 使ってはいけないもの | 主なテスト |
| --- | --- | --- | --- | --- |
| 純粋 | 下のどれにも当たらない `.ts` | 検証、変換、方針の判断、状態の遷移、HTML の部品 | hono(`hono/html` を除く)、drizzle-orm、better-auth、`env`、D1・R2 の handle、`fetch`、現在時刻、乱数、store・client・routes の読み込み | Vitest の単体テスト |
| schema | `schema.ts`、`*-schema.ts` | D1 のテーブル定義と、そこから導く型・検証 | hono、better-auth、`env`、D1・R2 の handle、`fetch`、現在時刻、乱数、store・client・routes | migration のテスト |
| store | `store.ts`、`*-store.ts` | D1・R2 の読み書き。条件は SQL に含める | hono、`fetch`、client・pages・routes | ローカルの D1・R2 を通すテスト |
| client | `*-client.ts` | 外部サービスとの通信と、応答の解析 | hono、drizzle-orm、`env`、D1・R2 の handle、store・pages・routes | 通信だけを置き換えたテスト |
| pages | `pages.ts`、`*-pages.ts`、`*-page.ts(x)` | HTML を組み立てる。値はエスケープする | drizzle-orm、better-auth、`env`、D1・R2 の handle、現在時刻、乱数、store・client・routes | 出力の HTML を確かめるテスト |
| routes | `routes.ts`、`*-routes.ts`、`api.ts`、`*-api.ts`、`middleware.ts`、`*-middleware.ts`、`src/routes/` の下のすべて | HTTP の入口。入力を解析し、純粋な処理・store・client・pages をつなぐ | (制限なし) | ローカルの HTTP・D1・R2 を通すテスト、Playwright |

依存の向きは、routes → {pages, store, client} → 純粋 の一方向にする。pages・store・client は互いを読み込まない(同じ層どうしは読み込んでよい)。型だけの読み込みは、依存に数えない。純粋な処理と pages は、時刻と乱数を自分で取得せず、境界が取得して引数で渡す(`now` を引数に取る)。

### 検査

`scripts/layers.test.mjs` が `src/` と、`components/` のサーバーコンポーネント(`'use client'` のないファイル)を調べる。読み込みは構文として読み、`env`・`fetch`・時刻・乱数・D1・R2 は本文の文字列照合で探すので、網の目は粗い(見つけられないものと誤って見つけるものは `scripts/layers.mjs` の先頭にある)。通ることは、守っている証明にはならない。レビューでは、特に次を見る。

- `*-routes.ts` と名付けたファイルは、何も検査されない。routes は「つなぐだけ」に保ち、判断や変換を書き込んでいないか。
- 純粋を表す名前なのに外に触れているファイルは、`scripts/layers.test.mjs` の `KNOWN` に記録してある。一覧は減らすだけにし、新しいファイルには層を表す名前を付ける。例外のファイルを変えるときは、純粋な部分を取り出して、一覧から消す。

## UI の部品(`components/`)

再利用する UI は、状態の有無によらず、`components/<名前>.tsx`(PascalCase)の BarefootJS のコンポーネントとして書く([開発方針](../../AGENTS.md)の「UI コンポーネント」)。`src/` からは `@/components/<名前>` で読み込む。このパスはビルドした `dist/components/` に解決されるので、部品を変えたら、テストの前に `pnpm build` を行う。

| 種類 | 見分け方 | 使うもの | 配る JS |
| --- | --- | --- | --- |
| client の部品 | ファイルの先頭が `'use client'` | 状態、イベントハンドラー、`ref`、`onMount` | 部品ごとの JS |
| サーバーコンポーネント | `'use client'` がない | props と `children` だけ | なし |

部品はディレクトリで入れ子にせず、`components/` に平らに置く。どの機能がどの部品でできているか、どの部品がいくつの機能に共有されているかは、ファイルの置き場所ではなく import で決まる。調べるには `node scripts/components.mjs`(機能ごとの一覧、`<機能>` で部品の木、`--shared`、`--uses <部品>`)を使う。ページが書いている生の `<button>`・`<input>`・`<form>` などの数(機能ごと)と、CSS のクラスの使用数・未定義・未使用・1 回だけは、`node scripts/classes.mjs`(`--raw`、`--undefined`、`--unused`、`--once`、`<クラス>`)で調べる。リテラルの class 属性だけを読むので、動的に作るクラス名と UnoCSS のユーティリティは、見えない(限界は `scripts/classes-query.mjs` の先頭にある)。

ブラウザーに届くもの(client の部品と、`vite*.config.ts` の入口)は、import をたどった先でも、zod、drizzle-orm、better-auth を読み込まない。zod は gzip で 40 KB あり、一時はトップの JS の 3 分の 1 を占めていた。ハンドル、スライドの名前、決まった語のように、形だけを確かめるときは、zod を読まない関数(`isHandle`、`isDeckSlug`、`registrationNoticeOf`)を使う。`scripts/client-imports.test.mjs` が見る。

サーバーコンポーネントが触れてよいものは pages の層に近く(`fetch` も使えない)、`scripts/layers.test.mjs` が見る。client の部品は調べないが、`@/zero/server` を読み込むと落ちる。BarefootJS は、サーバーコンポーネントに client の部品へ渡す関数(BF004)、イベントハンドラーと `ref`(BF005)、`/* @client */`(BF006)、`Context.Provider`(BF007)、key のない `.map()`(BF023)を書くとコンパイルを止める。コンパイルが通っても起きる落とし穴は、piconic-ai/barefootjs#4157 にある。レビューでは、特に次を見る。

- 関数を client の部品へ渡していないこと(BF004 は、オブジェクトの中の関数や、関数の呼び出しの戻り値を見逃す)。
- `'use client'` の部品からも使う共有の部品は、状態がなくても `'use client'` のままにする(BF003)。client の部品が `children` を出し入れし、その `children` をサーバーコンポーネントが渡す形は、黙って壊れるので避ける。
- HTML を文字列として読むテストは、`bf-s`、`bf` 属性、`data-key`、動的な文字のコメントが残ることを許す形で書く。ページの描画の入口を通さずに部品を直接呼ぶと `bf-s` が変わるので、その値だけをテストの中で置き換える。`__instanceId` は、アプリのコードでは渡さない。
- 純粋なテスト(`*.pure.test.*`)が関数を呼んで HTML の文字列を読んでいる部品と、通常の描画を通らない画面(保守中の画面など)から呼ばれる部品は、部品にするとビルド結果に依存する。移す前に、依頼者に相談する。

## 状態は型で表す

持つデータが違う状態は、判別可能な union で表す(実例は `src/publication/state.ts`)。遷移は、状態と操作を受け取って次の状態を返す純粋な関数にする(`src/publication/transitions.ts`)。`switch` には `default` を書かず、戻り値の型を明示する。状態や操作を足すと、未対応の分岐がコンパイルエラーになる。足す手順は、union に 1 つ足す → コンパイルエラーの箇所を直す → 例を 1 件テストに足す、の 3 つで済むようにする。

## 境界で解析する

リクエスト、外部からの応答、設定(`env`)、保存済みのデータは、信頼できない入力として扱う。routes・client・store が zod のスキーマでドメインの型に解析し、純粋な処理には解析済みの値だけを渡す。行の型と検証スキーマは、テーブル定義から導く([D1 のクエリとスキーマを変更する](development.md#d1-のクエリとスキーマを変更する))。

### ルートはファイル

ルートは `src/routes/` のファイルで、ファイルのパスがそのまま HTTP のルートになる(`mutes/[handle]/release.post.ts` は `POST /mutes/:handle/release`)。`ls src/routes` が、ルートの一覧である。手書きで登録するルートはない。調べるには `node scripts/routes.mjs` を使う(一覧、`<語>` で絞り込み、`--uses <ルート>` で参照元とテスト、`--open <ルート>` でハンドラー)。名前の規則、`_middleware.ts`、`early`・`constraints`・`onError`、別のホストのアプリ(`@operator`・`@content`・`@home`)は、`scripts/route-table-rules.mjs` の先頭にある。

- **表と URL**: `node scripts/route-table.mjs` が、ファイルから `src/app/route-table.gen.ts` を作る(手で編集しない)。URL は `routeOf('POST /mutes/:handle/release', { params })`(`@/zero/shared`)で作る。コードの中のパスの手書きは、`scripts/file-routes.test.mjs` の `KNOWN` に載せたものだけが許される。まとめて移す道具が `scripts/split-routes.mjs` にある。
- **ハンドラー**: すべて `defineHandler`(`@/zero/server`。共通の Env にない変数を持つ app は、`createFactory<その Env>()` から取る)で書く。ビルド時に静的なトップを作る app(`src/site/home-page.tsx` の `homeSite`)だけは pages の層で `@/zero/server` を読めず、`c.env` も使わないので、`hono/handler` から取る。middleware、`param`、`response`、検証の書き方は、`zero/server.ts` の先頭にある。

## テストの書き方

自動テストに最大限投資する。人の手による確認は、AI が自分で進められる範囲を狭めるので、最小限にする。カバレッジと複雑度の基準は [変更を確認する](development.md#変更を確認する) にある。

- **Given-When-Then**: テスト名に、前提・操作・期待する結果を書く。実装の詳細ではなく、外から観測できる結果を検証する。
- **意地悪な入力**: 純粋な処理を足す、または変えるときは、典型的な入力に加えて、空の値、境界値、不正な形式、HTML や script を含む文字列、絵文字やサロゲートペア、矛盾した状態を確かめる。
- **組み合わせ**: 独立した軸が 3 つ以上からむ判断は、`it.each` で表にする。組み合わせが数十に収まるなら、すべてを並べ、必ず有効な結果を返すことを確かめる。
- **実物を通す**: store と routes は、モックではなく、ローカルの D1・R2 と実際の HTTP で確かめる。置き換えるのは、外部サービスとの通信だけにする。
- **ブラウザが決めること**: CSP、sandbox、別 origin、cookie の扱いは、Playwright で確かめる。JS の戻り値ではなく、外に出た request、開いたページの数、ダウンロードの有無で判定する。viewer は Chromium・Firefox・WebKit で確かめる。
- **不具合の回帰**: 報告された不具合は、直す前に失敗するテストで再現する。同じ判断を共有する近くの入力も確かめる。

### 純粋関数のテストを分ける

入力だけから決まる結果を検証するファイルは `*.pure.test.ts`(TSX、MJS も同様)と名付ける。Miniflare、ファイルシステム、通信などを使うケースは通常の `*.test.ts`、実ブラウザーは `*.browser.test.ts`、実行時間の計測は `*.performance.test.ts` に置く。解析で判断できない依存を検証するケースには `*.integration.test.ts` を使う。ファイル名と依存の食い違いは、`scripts/pure-test-layout.test.mjs` が報告する。

### どの層で確かめるか

確かめたいことを観測できる、いちばん下の層で確かめる。上の層ほど遅く、準備が重く、結果が揺れやすい。

| 確かめたいこと | 層とファイル名 | 使うもの | この層では確かめられないこと |
| --- | --- | --- | --- |
| 判断、変換、状態の遷移、文言、URL の組み立て。境界値、意地悪な入力、組み合わせ | 純粋(`*.pure.test.*`) | 入力と戻り値だけ | 外の状態、DOM |
| 部品の構造。要素、role・aria・属性、分岐ごとの要素、どのイベントに処理が付き、どの signal を変えるか | IR(`@barefootjs/test` の `renderToTest` を使う `*.test.ts(x)`) | TSX をコンパイルした結果 | 処理の実行、データに応じた分岐、時間、通信、レイアウト |
| ブラウザーで動く処理の中身。入力から状態への反映、debounce、遅れて届いた応答の扱い、再試行、タイマー | 部品とクライアントの実行テスト | `createRoot` の中で動かした部品、`vi.stubGlobal` の DOM、`vi.useFakeTimers`、置き換えた `fetch` | 実際の hydration、レイアウト、ブラウザーによる強制 |
| サーバーが返すもの。SSR の HTML、status、header、redirect、D1 の行と R2 のオブジェクト。JavaScript なしの送信に対する応答 | HTTP(`*.test.ts`) | ローカルの D1・R2 と、アプリへの request | クライアントのコードが動いた後の画面 |
| ブラウザーだけが決めること。レイアウトと寸法、focus とキーボード、当たり判定、タッチ、履歴とページの移動、clipboard、CSP・sandbox・別 origin・cookie、Service Worker、engine ごとの違い | ブラウザー(`*.browser.test.ts`) | Playwright | — |

ファイル名は層ではなく依存で決める。部品を動かすテストでも、外の状態に依存しなければ `*.pure.test.tsx` になる。

ブラウザーテストには、利用者の操作ごとに主な流れを 1 つ通す役割もある。SSR の HTML、hydration、実際の endpoint がつながって動くことは、ブラウザーでしか確かめられない。

- 1 つの操作につき、ブラウザーで通す流れは、主な流れと、結果がブラウザーでしか見えない分岐だけにする。それ以外の分岐(エラーの種類、言語、入力の組み合わせ、応答が届く順序)は下の層で確かめる。
- ブラウザーテストを足す前に、「このテストに失敗してほしい変更は何か」を書き出し、下の層で失敗させられないかを確かめる。足す PR は、本文にその理由を書く(数は `scripts/browser-tests.test.mjs` が記録する)。
- 下の層へ移すときは、受け入れ条件の ID をテスト名に残し、観測できる結果を減らさない。手順は [ブラウザーテストから BarefootJS の IR に移す](browser-test-ir.md) にある。
- 揺れるテストの原因が、テストにあるとは限らない。製品の不具合が、揺れとして現れることがある。下の層へ移す前に、失敗を再現して原因を確かめる。

### ブラウザーテストを揺れにくく書く

CI で落ちたテストの原因は、ほとんどが「準備が終わる前に操作した、または読んだ」「時刻や、関係のない通信に左右された」のどちらかだった。

- **準備ができた合図を待ってから操作する。** `'use client'` の部品は、その module が動くまで操作を受け取らない(動く前に押した送信ボタンは、通常のフォーム送信になる。#1093)。ページを読み込んだあと、またはページ間の移動のあとは `pageReady(page)`、ページが替わったあとにレイアウトを測るときは `stylesApplied(page)` で待つ(どちらも `src/test-page-ready.ts`。理由は、そこの先頭のコメントにある)。スクロールや画面幅の変更のあとは、描画されたフレームを待つ。
- **固定の時間を待たない。** `waitForTimeout` と、`setTimeout` を包んだ `Promise` を足さない(`scripts/fixed-sleeps.test.mjs` が数える)。結果は `expect.poll`、locator の `waitFor`、`page.waitForResponse` で待つ。「何も起きない」ことは、あとから行った別の操作の結果を合図にして確かめる。`networkidle` は、最初の読み込みより後の同期点に使わない。
- **非同期に変わる表示は、1 回だけ読まない。** `expect.poll` で読む。待つ上限は既定の 10 秒(`vitest.config.ts`)のままにする。準備の前に操作したテストは、上限を延ばしても直らない。
- **時刻を渡す。** 壁時計を読んで比べない。ブラウザーでは `page.clock`、サーバー側には `now` を渡す(#1095)。
- **観測の範囲を絞り、レイアウトは関係で比べる。** request は、確かめる frame・経路と、確かめる操作より後のものだけを数える(#1064)。「A が B の右にある」のように比べ、数値で比べるときは許容差と根拠を書く。
- **答え終わってから閉じる。** ブラウザーを閉じても、テストが作っている途中の答えは続く。その途中で `platform.dispose()` を呼ぶと、テストが全部成功していても、未処理の拒否で job が落ちる(#1592)。ブラウザーは `openTestBrowser`(`src/test-open-browser.ts`)で開く。Playwright の route を通らない通信(ダウンロード、Service Worker、WebKit で選んだファイル)のためにサーバーを立てるときは、`serveHttp`(`src/test-http-server.ts`)を使い、ブラウザー、サーバー、platform の順に閉じる。
- **揺れを隠さない。** 原因を確かめずに timeout を延ばす、retry を足す、期待を緩める、という直し方をしない。落ちたテストは issue にして、再現してから原因を直す。

### 揺れたテストを隔離する

`main` で 2 回以上落ち、開いている issue があるテストは、直すまでの間、`scripts/quarantine.mjs` の一覧に記録して、`main` を止める実行から外せる(CI は警告だけの手順で流し続ける)。入れる条件、直したら行と issue を閉じること、自動で隔離しないことは、`scripts/quarantine.mjs` の先頭にある。一覧の各行の整合は `scripts/quarantine.test.mjs` が確かめる。

## 人の確認が要るもの

次のものは、ローカルでは確かめられない。PR に「人の確認」として残し、確かめたように書かない。

- 実際のメールの送信(ローカルでは送信箱に書くだけで、メールサービスは通らない)。
- 本番の domain、wildcard の配信、Cloudflare の cache。
- 実機のスマートフォンでの操作。
- 文言とデザインの良し悪し。
