# 設計の決まり

[開発方針](../../AGENTS.md)の「純粋関数を優先する」「純粋な処理と副作用を、ファイルで見分けられるようにする」を、層とテストの決まりとして具体化する。ここには、変わりにくい決まりだけを書く。機能ごとの設計は `docs/dev/fNN-*.md`、作業の計画と進み具合は issue に置く。

## 層

機能ごとのディレクトリ(`src/decks/`、`src/share/` など)の中で、ファイル名が層を表す。層は、そのファイルが外の世界の何に触れてよいかを決める。

アプリ全体の入口は `src/app/` にある。`routes.tsx` が経路を組み立て(Hono の app)、`worker-routes.ts` が Worker の入口(`cloudflare.config.ts` の `worker.entrypoint`。名前付き entrypoint もここ)である。サービス画面の共通レイアウトは `src/site/service-page.tsx` が描画する。静的に生成するトップも、同じヘッダー・フッターと、ビルドで生成したスタイルシートを使う。

| 層 | ファイル名 | 役割 | 使ってはいけないもの | 主なテスト |
| --- | --- | --- | --- | --- |
| 純粋 | 下のどれにも当たらない `.ts` | 検証、変換、方針の判断、状態の遷移、HTML の部品 | hono(`hono/html` を除く)、drizzle-orm、better-auth、`env`、D1・R2 の handle、`fetch`、現在時刻、乱数、store・client・routes の読み込み | Vitest の単体テスト |
| schema | `schema.ts`、`*-schema.ts` | D1 のテーブル定義と、そこから導く型・検証 | hono、better-auth、`env`、D1・R2 の handle、`fetch`、現在時刻、乱数、store・client・routes | migration のテスト |
| store | `store.ts`、`*-store.ts` | D1・R2 の読み書き。条件は SQL に含める | hono、`fetch`、client・pages・routes | ローカルの D1・R2 を通すテスト |
| client | `*-client.ts` | 外部サービスとの通信と、応答の解析 | hono、drizzle-orm、`env`、D1・R2 の handle、store・pages・routes | 通信だけを置き換えたテスト |
| pages | `pages.ts`、`*-pages.ts`、`*-page.ts(x)` | HTML を組み立てる。値はエスケープする | drizzle-orm、better-auth、`env`、D1・R2 の handle、現在時刻、乱数、store・client・routes | 出力の HTML を確かめるテスト |
| routes | `routes.ts`、`*-routes.ts`、`api.ts`、`*-api.ts`、`middleware.ts`、`*-middleware.ts` | HTTP の入口。入力を解析し、純粋な処理・store・client・pages をつなぐ | (制限なし) | ローカルの HTTP・D1・R2 を通すテスト、Playwright |

依存の向きは、routes → {pages, store, client} → 純粋 の一方向にする。pages・store・client は互いを読み込まず、routes を読み込まない(同じ層どうしは読み込んでよい)。純粋な処理と schema は、store・client・routes を読み込まない。HTML の部品は、名前が純粋でも pages でも、互いに読み込んでよい。型だけの読み込み(`import type`、`import { type A }`)は、依存に数えない。

純粋な処理と pages は、時刻と乱数を自分で取得しない。境界(routes、store、client)が取得して、引数で渡す。純粋な処理が「いま」を必要とするなら、`now` を引数に取る。`new Date(value)` のように、渡された値から日付を作ることは構わない。

### 検査

`scripts/layers.mjs` が、ファイル名から層を決め、その層が使ってはいけないものを探す。読み込みは TypeScript の parser で `import` と `export ... from` の宣言を読み取る。それ以外(`env`、`fetch`、時刻、乱数、D1・R2 の handle)は、宣言とコメントを除いた本文から、文字列の照合で探す。`scripts/layers.test.mjs` が `src/` の全ファイルを調べ、決まりに反するファイルがあると失敗する。`pnpm test` と、CI の `pnpm test:coverage` の中で動く。

本文の検査は文字列の照合で、網の目は粗い。検査が通ることは、決まりを守っていることの証明にはならない。次のことは、レビューで確かめる。

- 見つけられないもの: 別名で読み込んだ関数、動的な `import()`、`globalThis.fetch`、ライブラリの中で起きる通信。
- 誤って見つけるもの: 文字列や HTML のテンプレートの中に書いた `fetch(` や `env.NAME`。
- 名前による抜け道: `*-routes.ts` と名付けたファイルは、何も検査されない。routes は「つなぐだけ」に保ち、判断や変換を書き込んでいないかを見る。
- 対象は `src/` と、`components/` の `'use client'` のないファイル(サーバーコンポーネント)である。client の部品は調べない。

### 既知の例外

名前は純粋を表すのに、外の世界に触れているファイルが 5 ある(`src/auth/owner-session.ts` など)。一覧は `scripts/layers.test.mjs` の `KNOWN` にあり、ファイルごとに、何に触れているかを記録している。

- 一覧は減らすだけにする。新しいファイルを足さない。新しいファイルには、層を表す名前を付ける。
- 例外のファイルを変えるときは、純粋な部分を別のファイルに取り出すか、層を表す名前に変えて、一覧から消す。
- 例外のファイルが触れるものを増やしても、減らしても、テストは失敗する。記録を実際に合わせる。

## UI の部品(`components/`)

再利用する UI は、状態の有無によらず、`components/` の BarefootJS のコンポーネントとして書く([開発方針](../../AGENTS.md)の「UI コンポーネント」)。次の 2 種類がある。

| 種類 | 見分け方 | 使うもの | 配る JS |
| --- | --- | --- | --- |
| client の部品 | ファイルの先頭が `'use client'` | 状態、イベントハンドラー、`ref`、`onMount` | 部品ごとの JS を配る |
| サーバーコンポーネント | `'use client'` がない | props と、渡された `children` だけ | なし(0.43.0 で確かめた) |

置き場所とファイル名は、どちらも `components/<名前>.tsx`(名前は PascalCase)。`src/` からは `@/components/<名前>` で読み込む。このパスはビルドした `dist/components/` に解決されるので、部品を変えたら、テストの前に `pnpm build` を行う。

### サーバーコンポーネントが触れてよいもの

pages の層と同じにする。表示だけを決める。D1・R2・`env`・`fetch`・現在時刻・乱数に触れない。値は props で受け取る。モジュールの最上位に副作用を書かない(ブラウザーでは動かず、診断も出ない)。

BarefootJS は、サーバーコンポーネントに次のものを書くとコンパイルを止める。

- client の部品に渡す関数(BF004)、要素のイベントハンドラーと `ref`(BF005)、`/* @client */`(BF006)、`Context.Provider`(BF007)。
- key のない `.map()`(BF023)。

BF004 は構文の一部だけを見ている。オブジェクトの中の関数(`cfg={{ fmt: (n) => … }}`)や、関数の呼び出しの戻り値は、コンパイルが通る(#4157 の 4)。コンパイルが通ったことを、client の部品へ関数を渡していない根拠にせず、レビューで確かめる。

### 'use client' のままにするもの

- `'use client'` の部品は、サーバーコンポーネントを読み込めない(BF003)。`'use client'` の部品からも使う共有の部品は、状態がなくても `'use client'` のままにする(piconic-ai/barefootjs#4157 の 6。設計の判断待ち)。
- client の部品が `{open() && props.children}` のように `children` を出し入れし、その `children` をサーバーコンポーネントが渡す形は、黙って壊れる(#4157 の 1)。避ける。

### 出力に残るもの

サーバーコンポーネントは、`bf-p`(props の JSON)と、client の JS を出さない。一方で、`bf-s`(位置から決まる値)、動的な部分の `bf` 属性、key つきの `.map()` の `data-key`、動的な文字の目印のコメントは、いまも出る(#4157 の 3)。HTML を文字列として読むテストは、これらを許す形で書く。`bf-s` は、ページの描画の入口(`servicePage` など)を通ると位置から決まるが、`viewerActions()` のように、入口を通さずに関数として直接呼ぶと、呼ぶたびに変わる。`__instanceId` は、コンパイラーが部品の間で渡す内部の props なので、アプリのコードでは渡さない。同じ HTML を返すことを確かめるテストが、入口を通さない呼び出しを読むときは、その部品の `bf-s` だけを、テストの中で同じ値に置き換える(ページ全体の描画は、入口を通す)。移す前後の差が、これらの属性と目印だけであることを、PR で確かめる。

### 検査

サーバーコンポーネント(`components/` の、`'use client'` のないファイル)は、`scripts/layers.test.mjs` が pages の層と同じ決まりで見る。D1・R2・`env`・`fetch`・現在時刻・乱数に触れるか、`*-store`・`*-client`・`*-routes` を読み込むと、CI が失敗する。client の部品はブラウザーで動くので、この検査の対象にしない。

### 文字列として呼ばれる部品は移さない

純粋なテスト(`*.pure.test.*`)が、関数を呼んで HTML の文字列を読んでいる部品は、部品にするとビルドした `dist/components/` に依存し、純粋なテストの決まり(下の「純粋関数のテストを分ける」)と合わなくなる。保守中の画面のように、通常のページの描画を通らない画面から呼ばれる部品も同じである。どちらかに当たる部品は、移す前に、依頼者に相談する。

## 状態は型で表す

持つデータが違う状態は、判別可能な union で表す。独立したフラグや省略可能なフィールドを並べると、実際にはありえない組み合わせを型が許してしまう。

```ts
// 悪い例: 4 つのフィールドの組み合わせの多くは、ありえない
interface Publication {
  published: boolean
  paused: boolean
  deploymentId?: string
  resumeDeploymentId?: string
}

// 良い例: ありうる状態だけを並べる
type Publication =
  | { kind: 'draft' }
  | { kind: 'public'; deploymentId: string }
  | { kind: 'paused'; resumeTo: string | null }
```

公開の状態は、実際にこの形で持っている(`src/publication/state.ts`)。遷移は、状態と操作を受け取って次の状態を返す純粋な関数にする(`src/publication/transitions.ts`)。`switch` には `default` を書かず、関数の戻り値の型を明示する。状態や操作を足すと、未対応の分岐で値を返さない経路ができ、コンパイルエラーになる。

状態や操作を足すときの手順は、union に 1 つ足す → コンパイルエラーが未対応の箇所を示す → 例を 1 件テストに足す、の 3 つで済むようにする。

## 境界で解析する

リクエスト、外部からの応答、設定(`env`)、保存済みのデータは、信頼できない入力として扱う。routes・client・store が zod のスキーマでドメインの型に解析し、純粋な処理には解析済みの値だけを渡す。純粋な処理の中で、同じ検証を繰り返さない。行の型と検証スキーマは、テーブル定義から導く([D1 のクエリとスキーマを変更する](development.md#d1-のクエリとスキーマを変更する))。

### ルートのハンドラー

ルートのハンドラーは、すべて Hono の `defineHandler` で書く(#1505)。

ルートのファイルで `export const constraints = { id: '[1-9][0-9]*' }` のようにパラメーター名ごとの正規表現を指定すると、Hono に登録するパスだけに制約が付き、`RouteKey` は変わらない。
同じディレクトリの別のルートとハンドラーを共有するときは、`export { default, constraints } from './[id].get'` のように default と必要な制約を再エクスポートできる。

- **`defineHandler` の取り方**: `@/zero/server`(`zero/server.ts`)から読み込む。基盤の入口は 2 つで、`@/zero/server` は Worker だけのコード(`defineHandler`)、`@/zero/shared` はブラウザーに出てもよいコード(`routeOf`)である。`@/zero/server` は、routes の層だけが読む。ほかの層と、ブラウザーに出る部品が読むと、`scripts/layers.mjs` の検査が落ちる。これは `createFactory<{ Bindings: Env }>()` から取ったもので、型引数を書かなくても `c.env` に型が付く。Hono の app が、アプリ共通の Env にない変数(`c.set` で書く値、`use()` の middleware が置く値)を持つファイルだけは、そのファイルで `createFactory<その Env>()` から取る。型引数で補わない。静的に生成するトップの app(`src/site/home-page.tsx` の `homeSite`)は pages の層にあり、routes の層の `zero/server.ts` を読み込めない。`c.env` も使わないので、`hono/handler` から読み込む。
- **middleware**: ルートに渡す middleware(`requireOwner`・`ownOrigin`・`jsonOnly`・`formOnly`・`csrf()` など)は、`defineHandler(...)` の中、ハンドラーの前に渡す。`requireOwner` を前に渡すと、`c.get('owner')` に型が付く。`use()` で掛ける middleware は、そのまま使ってよい。ディレクトリ以下の全ルートに掛ける middleware は、そのディレクトリの `_middleware.ts` から default export する。一部のルートだけに掛けるものは、各ルートの `defineHandler` に渡す。
- **パスの値**: `param` に `z.object({ 名前: z.string() })` を渡し、ハンドラーの第 2 引数から読む。
- **JSON の応答**: 成功の応答は `response` に `z.strictObject` の schema を渡し、値を返す。schema に変換(`transform`・`default`・`coerce`)を使わない。2xx でも 200 でないときは `c.status()` で決める。検証は本番でも常に行い、schema に合わない応答は 500 になって、`onError` がログに残す。エラーの JSON は、本文を変えずに `HTTPException` として投げる(`throw new HTTPException(404, { res: c.json(本文, 404) })`)。
- **JSON でない応答**: HTML、リダイレクト、ファイルを返すルートと、共通の関数(`afterChange`・`signedOut` など)が返す応答をそのまま返すルートには、`response` を渡さない。
- **リクエストの検証**: `json`・`query`・`form` の schema に任せると、失敗したときの 400 の本文が `{ "error": "Validation failed", "issues": [...] }` になる。クライアントが今の本文を読むルートや、失敗を HTML やリダイレクトで返すルートは、ハンドラーの中で検証する。

`scripts/route-handlers.test.mjs` が、`src/` に手書きで登録されたルートを読み、最後のハンドラーが `defineHandler` で作ったものかを確かめる。いまは、手書きで登録するルートはなく、例外の一覧(`KNOWN`)は空である。`src/routes/` のファイルは、`scripts/file-routes.test.mjs` が、default export が `defineHandler` であることを確かめる。

### ルートはファイル

ルートは `src/routes/` のファイルで、ファイルのパスがそのまま HTTP のルートになる。`ls src/routes` が、ルートの一覧である。

- **名前**: `mutes/[handle]/release.post.ts` は `POST /mutes/:handle/release`。`index` はそのディレクトリ自身、`[...rest]` は末尾の `*`、メソッドは `get`・`post`・`put`・`patch`・`delete`・`all`。`_` で始まるディレクトリはそのまま使える(`_offline/evict.get.ts`)。`_` や `test-` で始まるファイルは、ルートではない補助である。
- **`_middleware.ts`**: そのディレクトリ以下に、ルートより先に掛かる(`export default` に middleware を 1 つか配列で)。
- **`export const early = true`**: 保守中のゲートやレート制限より前に答えるルート(ヘルプ、利用規約など)。`export const constraints`(パラメーターの正規表現)と、`export const onError`(そのルートの例外だけを扱う)も、ファイルが決める。
- **別のホストのアプリ**: 最初のディレクトリが `@operator`、`@content`、`@home` のファイルは、それぞれ operator ホスト、デプロイごとの content origin、匿名トップページの入口のルートになる(`@operator/metrics.get.ts` は operator ホストの `GET /metrics`)。アプリは、リクエストごとの部分(Access の確認、デプロイの番号など)だけを持ち、残りは表を読んで登録する(`operatorApp`、`contentApp`、`anonymousHome`)。
- **表と検査**: `node scripts/route-table.mjs` が、ファイルから `src/app/route-table.gen.ts` を作る(手で編集しない。古いと CI が落ちる)。`routeOf('POST /mutes/:handle/release', { params })`(`@/zero/shared`)が、表のキー(main のルートだけ)から URL を作る。コードの中のパスの手書きは、`scripts/file-routes.test.mjs` の `KNOWN` に載せたものだけが許される。同じ形のルートを、まとめて移す道具が `scripts/split-routes.mjs` にある。

## テストの書き方

自動テストに最大限投資する。人の手による確認は、AI が自分で進められる範囲を狭めるので、最小限にする。

- **Given-When-Then**: テスト名に、前提・操作・期待する結果を書く。実装の詳細ではなく、外から観測できる結果を検証する。
- **意地悪な入力**: 純粋な処理を足す、または変えるときは、典型的な入力に加えて、空の値、境界値、不正な形式、HTML や script を含む文字列、絵文字やサロゲートペア、矛盾した状態を確かめる。1 つずつ差し替えて、落ちないことと、不変条件を満たすことを見る。
- **組み合わせ**: 独立した軸が 3 つ以上からむ判断(公開の状態 × 操作 × 操作する人など)は、`it.each` で表にする。状態と操作の組み合わせが数十に収まるなら、すべてを並べ、必ず有効な結果を返すことを確かめる。
- **実物を通す**: store と routes は、モックではなく、ローカルの D1・R2 と実際の HTTP で確かめる。置き換えるのは、外部サービスとの通信だけにする。モックで成功させた結果を、連携が動く根拠にしない。
- **ブラウザが決めること**: CSP、sandbox、別 origin、cookie の扱いは、Playwright で確かめる。JS の戻り値ではなく、外に出た request、開いたページの数、ダウンロードの有無で判定する。viewer は Chromium・Firefox・WebKit で確かめる。
- **不具合の回帰**: 報告された不具合は、直す前に失敗するテストで再現する。同じ判断を共有する近くの入力も確かめる。

カバレッジと複雑度の基準は [変更を確認する](development.md#変更を確認する) にある。

### 純粋関数のテストを分ける

入力だけから決まる結果を検証するファイルは `*.pure.test.ts`（TSX、MJS も同様）と名付ける。同じ機能でも、外の状態を使うケースは別ファイルに置く。たとえば `src/preview/stored-file.pure.test.ts` は URL の組み立てと解析を検証し、`src/preview/stored-file-store.test.ts` はローカル R2 に保存した内容を読み返す。入力から作る日付やハッシュ、メモリ上の HTML の組み立ては純粋な側で検証できる。

Miniflare、ファイルシステム、通信などを使うケースは通常の `*.test.ts` に置く。実ブラウザーを使うケースは `*.browser.test.ts`、実行時間に上限を設けて計測するケースは `*.performance.test.ts` に置く。

`scripts/pure-test-layout.test.mjs` は、テストとそこから読み込むローカルモジュールをたどり、ファイル名と依存の食い違いを報告する。型だけの import は依存に数えない。外部パッケージ内部の副作用など、解析で判断できない依存を検証するケースには `*.integration.test.ts` を使い、境界の選択はレビューで確かめる。

### どの層で確かめるか

確かめたいことを観測できる、いちばん下の層で確かめる。上の層ほど遅く、準備が重く、実行のたびに結果が揺れやすい。

| 確かめたいこと | 層とファイル名 | 使うもの | この層では確かめられないこと |
| --- | --- | --- | --- |
| 判断、変換、状態の遷移、文言、URL の組み立て。境界値、意地悪な入力、組み合わせ | 純粋(`*.pure.test.*`) | 入力と戻り値だけ | 外の状態、DOM |
| 部品の構造。要素、role・aria・属性、分岐ごとの要素、どのイベントに処理が付き、どの signal を変えるか | IR(`@barefootjs/test` の `renderToTest` を使う `*.test.ts(x)`) | TSX をコンパイルした結果 | 処理の実行、データに応じてどの分岐が出るか、時間、通信、レイアウト |
| ブラウザーで動く処理の中身。入力から状態への反映、debounce、遅れて届いた応答の扱い、再試行、タイマー | 部品とクライアントの実行テスト(部品や `*-client.ts` を Vitest の中で動かすテスト) | `createRoot` の中で動かした部品、`vi.stubGlobal` で入れた DOM の代わり、`vi.useFakeTimers`、置き換えた `fetch` | 実際の hydration、レイアウト、ブラウザーによる強制 |
| サーバーが返すもの。SSR の HTML、status、header、redirect、D1 の行と R2 のオブジェクト。JavaScript なしの送信に対する応答 | HTTP(`*.test.ts`) | ローカルの D1・R2 と、アプリへの request | クライアントのコードが動いた後の画面 |
| ブラウザーだけが決めること。レイアウトと寸法、focus とキーボード、当たり判定、タッチ、履歴とページの移動、clipboard、CSP・sandbox・別 origin・cookie、Service Worker、engine ごとの違い | ブラウザー(`*.browser.test.ts`) | Playwright | — |

ファイル名は層ではなく依存で決める([純粋関数のテストを分ける](#純粋関数のテストを分ける))。たとえば、部品を動かすテストでも、外の状態に依存しなければ `*.pure.test.tsx` になる。

ブラウザーテストには、上の表の最後の行に加えて、利用者の操作ごとに主な流れを 1 つ通す役割がある。SSR の HTML、hydration、実際の endpoint がつながって動くことは、ブラウザーでしか確かめられない。

- 1 つの操作につき、ブラウザーで通す流れは、主な流れと、結果がブラウザーでしか見えない分岐だけにする。それ以外の分岐(エラーの種類、言語、入力の組み合わせ、応答が届く順序)を、ブラウザーで繰り返さない。下の層で確かめる。
- ブラウザーテストを足す前に、「このテストに失敗してほしい変更は何か」を書き出し、それを下の層で失敗させられないかを確かめる。下の層で失敗させられるなら、下の層に書く。
- ブラウザーテストの宣言の数は、`scripts/browser-tests.test.mjs` が `*.browser.test.*`・`*.browser.spec.*` のファイルごとに記録している(`it`・`test` とその変形、別名に入れたものを数える)。実ブラウザーを開くテストは、このファイル名に置く。一覧は木と一致させる。下の層へ移したら数を減らし、0 になった行は消す。改名・分割したら、新しいファイル名に記録を移す。数を増やす、またはファイルを足す PR は、本文に、そのテストに失敗してほしい変更と、下の層ではそれを失敗させられない理由を書く。
- ブラウザーテストを下の層へ移すときは、受け入れ条件の ID をテスト名に残し、観測できる結果を減らさない。ブラウザーでしか見えない結果が残るなら、それだけを確かめる短いブラウザーテストを残す。移す手順は [ブラウザーテストから BarefootJS の IR に移す](browser-test-ir.md) にある。
- 揺れるテストの原因が、テストにあるとは限らない。製品の不具合が、揺れとして現れることがある。下の層へ移す前に、失敗を再現して、原因を確かめる。

### ブラウザーテストを揺れにくく書く

CI で時々落ちたテスト(多くはブラウザーテスト)の原因は、ほとんどが「準備が終わる前に操作した、または読んだ」「時刻や、関係のない通信に左右された」のどちらかだった。次の決まりで防ぐ。

- **準備ができた合図を待ってから操作する。** `'use client'` の部品は、その module が動くまで操作を受け取らない。動く前に押した送信ボタンは、通常のフォーム送信になる(#1093)。hydration の前後で、目印になる DOM の変化がないことがあり、画面の見た目だけでは待てない。ページ間の移動(router)のあとは、移動先の見出しが出ていても、部品はまだ動き出していないことがある。リンクやフォームでページを読み込んだあと、またはページ間の移動(router)のあとに部品を操作するときは、`src/test-page-ready.ts` の `pageReady(page)` で待つ。読み込んだページの部品は `DOMContentLoaded` までに動き、router は移動の始めから移動先の部品を動かし終えるまで `<html>` に `data-bf-navigating` を付ける。見出しや URL は、部品が動く前に変わることがある。`page.goto` は既定で `load` まで待つので、`goto` のすぐあとには要らない。スクロールや画面幅の変更のあとは、描画されたフレームを待ってから操作する。描画の前の操作は、意図しない要素(別の frame など)に届くことがある(#1001、#1083)。
- **固定の時間を待たない。** `waitForTimeout` と、`setTimeout` を包んだ `Promise` を足さない。結果が出るのを、`expect.poll`、locator の `waitFor`、`page.waitForResponse` で待つ。「何も起きない」ことを確かめるときも、固定の時間を空けない。あとから行った別の操作の結果が出たことを合図にして、その時点で、起きてはいけないことが起きていないことを確かめる。
- **`networkidle` を、最初の読み込みより後の同期点に使わない。** `page.waitForLoadState('networkidle')` は、一度その状態になったページでは、すぐに返る。操作のあとの通信を待つなら、その応答(`page.waitForResponse`)か、画面の変化を待つ。
- **操作の直後に、1 回だけ読まない。** 非同期に変わる表示を `expect(await locator.textContent())` で 1 回だけ読むと、変わる前の値を読むことがある。`expect.poll` で読む。
- **待つ上限は、止まったと判断できる長さにする。** `expect.poll` の既定の上限は 10 秒にしてある(`vitest.config.ts`)。結果が出れば poll はすぐに終わるので、上限が長くてもテストは遅くならない。poll ごとに短い上限を渡さない。ただし、上限を延ばして直るのは、待つ相手が正しいテストだけである。準備の前に操作したテストは、上限を延ばしても直らない。
- **時刻を渡す。** 壁時計を読んで比べない。ブラウザーでは `page.clock` を使い、サーバー側には `now` を渡す。サーバーが記録した時刻を確かめるときは、下限を操作の前に、上限を結果を観測したあとに読んだ時刻から求める(#1095)。
- **観測の範囲を絞る。** request は、ページ全体ではなく、確かめる frame・経路と、確かめる操作より後のものだけを数える(#1064)。
- **レイアウトは関係で比べる。** 「A が B の右にある」「はみ出さない」のように比べる。座標や寸法を数値で比べるときは、許容差と、その根拠を書く。クリックやフォームの送信でページが替わったあとに測るときは、要素が見えたことではなく、スタイルシートが当たったことを、`src/test-page-ready.ts` の `stylesApplied(page)` で確かめてから測る(#1105)。画面幅の変更、フォントと画像の読み込み、スクロールのあとは、描画されたフレームを待ってから測る。
- **揺れを隠さない。** 原因を確かめずに timeout を延ばす、retry を足す、期待を緩める、という直し方をしない。落ちたテストは issue にして、再現してから原因を直す。

固定の時間を待つ処理は、`scripts/fixed-sleeps.test.mjs` が数える。対象は `src/`・`components/`・`scripts/`・`watcher/` のテスト(`*.test.*`、`*.spec.*`)と補助ファイル(`test-*.ts`、`*-test-support.ts`)である。`node_modules/`、`scripts/fixtures/`、検査例を含む `scripts/fixed-sleeps.pure.test.mjs` は除く。`waitForTimeout`、タイマーだけで解決する `Promise`、`timers/promises` の `setTimeout` をファイルごとに数える。既知の一覧(`KNOWN`)は減らすだけにする。固定の待ちを結果を待つ書き方に直したら数を減らし、0 になった行は消す。ファイルを改名・分割したら、新しいファイル名に記録を移し、合計を増やさない。自作の待ち関数は定義で一度だけ数える。`page['waitForTimeout']` などの別表記と、同じファイルで待ちを一つ消して別の待ちを足す変更は検出できない。これらはレビューで確かめる。

### 揺れたテストを隔離する

`main` で何度も落ちる揺れたテストは、原因を直すまでの間、`main` を止める実行から外す。外したテストは、`scripts/quarantine.mjs` の一覧(`QUARANTINE`)に、ファイル、テストの題名、落ちるエンジン(`chromium`・`webkit`・`firefox`)、揺れの issue の番号を書いて記録する。

- **入れる条件:** `main` の CI で 2 回以上落ち、その揺れを記録した開いている issue がある。1 回だけの失敗は、これまでどおり issue にして調べる。
- **外したあとも流す。** CI は、外したテストを同じエンジンで、警告だけを出す手順で流し続ける。落ちると `A quarantined test failed` の警告が出る。隔離は揺れを隠すことではなく、直すまでの間、ほかの merge を止めないための仕組みである。
- **直したら一覧から消す。** 揺れを直す PR で、一覧の行も消す。その PR の CI で、テストが `main` を止める実行に戻る。
- **issue は開いたままにする。** 警告だけの手順での失敗は、flaky-watch に記録されない。そのため、flaky-watch の掃除(7 日間再現がない issue を閉じる)は、一覧にある issue を閉じない。直した PR で行を消し、issue も閉じる。
- **一覧は手で変える。** 自動で隔離しない。本当の不具合が、揺れとして現れることがあるからである。

一覧の各行が、実在するテストの題名と、知られたエンジンと、issue の番号を持つことは、`scripts/quarantine.test.mjs` が確かめる。Vitest はファイルの名前を含めずに題名で絞り込むので、同じ題名や、その題名で終わる題名のテストがほかにないことも、同じ検査が確かめる。

## 人の確認が要るもの

次のものは、ローカルでは確かめられない。PR に「人の確認」として残し、確かめたように書かない。

- 実際のメールの送信(ローカルでは送信箱に書くだけで、メールサービスは通らない)。
- 本番の domain、wildcard の配信、Cloudflare の cache。
- 実機のスマートフォンでの操作。
- 文言とデザインの良し悪し。
