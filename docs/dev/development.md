# 開発する

[BarefootJS](https://barefootjs.dev) と Hono を使い、Cloudflare Workers で動かす。HTML は JSX でサーバーレンダリングし、クライアント側を hydration する。

## ローカルで起動する

CI と同じ Node.js 24・pnpm 12.16.1 を使用する。

```sh
pnpm install
pnpm dev
```

`pnpm dev` は `vite dev` と `cf dev` を起動する。Worker はポート 8787 で待ち受ける。ローカルの D1・R2 の保存先は `SLIDE_PERSIST_TO` で指定し、未設定時はプラグインの既定値を使う。初回起動の前に保存先を指定し、`node scripts/local-migrate.mjs "$SLIDE_PERSIST_TO"` でローカル D1 の migration を適用する。以前、開発サーバーの `--var` で渡していた値は、環境変数 `SLIDE_DEV_<NAME>` で渡す。対象の名前は `PUBLIC_ORIGIN`、`CONTENT_ORIGIN`、`BETTER_AUTH_SECRET`、`MAIL_OUTBOX`、`LUMA_FEED_MOCK`、`MAINTENANCE`、`OPEN_SIGNUP`。秘密情報はファイルにもコマンドライン引数にも書かない。

アップロードの D1・R2 を含む確認手順は、[アップロードを試す](f01-local-slice.md#ローカルで確認する)を参照する。

## ビルド・デプロイする

```sh
pnpm build
```

本番への反映は、tagpr のリリース PR を merge したときに、Workers Builds が `release` ブランチから行う([本番に反映する](deploy.md))。migration の順序、反映後の確認、分担、設計は [本番に反映する](deploy.md) と [リリースの流れの設計](release-flow.md) を参照する。

## コンポーネントを調べる

入力や選択を持つ再利用 UI の実装例は [AccountPicker](../../components/AccountPicker.tsx)。TSX で状態と表示の対応を書き、Vite で SSR テンプレートとクライアント側のコードを生成する。新しい部品は `pnpm build` のあと、実際のページでブラウザーから操作する。SSR のマークアップに加えて、ビルドされたクライアントコードが読み込まれ、選んだ値がフォームに反映されることまで確かめる。

コンポーネントの API とフレームワークの仕様は `bf` CLI で調べる。コマンド一覧は `pnpm exec bf --help` で確認する。

| コマンド | 用途 |
| --- | --- |
| `pnpm exec bf search <term>` | コンポーネントを検索する |
| `pnpm exec bf add <component>` | コンポーネントを追加する |
| `pnpm exec bf docs <component>` | コンポーネントの API を読む |
| `pnpm exec bf debug graph <component>` | `"use client"` コンポーネントの signal・memo・DOM の対応と依存関係を調べる |
| `pnpm exec bf debug why-update <component> <binding>` | ある表示(`s0` などの slot、属性名)が、どの signal や prop で更新されるかを調べる |
| `pnpm exec bf debug trace <component> <signal>` | ある signal の変化が、どこまで伝わるかを調べる |
| `pnpm exec bf guide` | フレームワークのガイドを読む |

`bf debug graph` の出力は、signals・memos・props・dom bindings・dependency graph の順に並ぶ。依存関係の図は後半にあるので、`head` で切らずに全部読む。`--json` を付けると、必要な項目だけを取り出せる。編集の前に実行し、結果を読んでから変える。`pnpm exec` が動かない環境では `node_modules/.bin/bf` を使う。

`bf debug` はソースを静的に読むので、実行時のことは示さない。たとえば `slider?.style.setProperty('--p', progress())` の effect は、`slider` がないと `progress` を読まず、依存が登録されない。それでも `bf debug graph` は、`progress -> effect:e0` と常に依存するように表示する。値が二度書かれる、生成された印がぶつかる、属性名が違う(`readonly` と `readOnly`)といった不具合も、図には現れない。これらは、ブラウザで再現し、`public/components/` の生成されたコードを読んで確かめる。

`vite build` が生成する `dist/`、`public/components/`(ページ間を移る router の入口 `public/components/assets/router.js` を含む。元は `src/site/router-client.ts`)、`public/index.html`、`public/_home/`と、旧 HTML 用に `vite build -c vite.drop.config.ts` が生成する `public/drop-core.js`と、`vite build -c vite.offline.config.ts` が生成する `public/offline-sw.js`(一度開いたスライドを手元に残す Service Worker)と `public/offline-client.js`(その script を読む側。元は `src/offline/`)は直接編集せず、ソースを変更して再生成する。`pnpm build` はすべてを実行する。ドロップ枠のブラウザのテスト(`src/drops/drop.browser.test.ts`)と、版の origin が Service Worker を配るテスト(`src/offline/` の配信のテスト)も、生成済みのファイルを読むので、`pnpm build` の後に実行する。トップページのテスト（`src/site/home-routes.test.ts` と `src/site/home-page.browser.test.ts`）は生成済みのトップページ(日本語は `public/index.html`、英語は `public/_home/en/index.html`)を読むので、`pnpm build` の後に実行する。トップページは生成時のスクリプト名(ハッシュ付き)を参照するので、`vite build` のたびにトップページも書き直す。`pnpm dev` の起動中にトップページの説明を変えたときは、`pnpm build` で生成し直す。

## D1 のクエリとスキーマを変更する

D1 へのアクセスには [Drizzle ORM の D1 driver](https://orm.drizzle.team/docs/connect-cloudflare-d1) を使う。テーブル定義は `src/db/schema.ts` に置き、行の型は `$inferSelect` から導出する。保存データは `drizzle-zod` の `createSelectSchema` で同じ定義から検証スキーマを導出し、読み取り時に解析する。API ではリクエストの `env.DB` を `drizzle()` に渡す。

スキーマを変更するときは、テーブル定義を更新し、`pnpm exec cf d1 migrations create <name>` で追加した SQL に同じ変更を書く。migration は引き続き `migrations/` で管理する。手元の D1 には `node scripts/local-migrate.mjs "$SLIDE_PERSIST_TO"` で適用する。本番へは、リリース PR を merge したあとに Workers Builds が動かす `scripts/release-deploy.mjs` が適用する(手で適用しない。[本番に反映する](deploy.md))。適用済みの migration と適用履歴は変更しない。SQLite の CHECK 制約を変えるときは、`0002_session_states.sql` のように `PRAGMA defer_foreign_keys` の中でテーブルを作り直す。`decks` と `deployments` は互いを外部キーで参照するので、どちらかを作り直すときも同じ PRAGMA の中で行う。

容量制限を伴う作成、受信 lease の取得、ファイル確定、finalize は、条件を SQL 内に含めて更新する。条件の確認を事前の SELECT に分けると、同時リクエストによって制限を超える可能性がある。

`src/db/test-migrations.ts` が `migrations/` を順に適用する。`src/db/deployment-source-migration.test.ts` は、空の D1 に最初から最後まで適用できることも確かめる。`src/db/github-removal-migration.test.ts` は、適用後のスキーマに、リポジトリの連携の表と、リポジトリに従う公開のための列がないことを確かめる。`src/db/migrations.test.ts` は旧スキーマのデータが移行後も残ることを確認する。`src/db/destructive-migrations.test.ts` は、0036 以降でデータを消す migration を数え、[本番に反映する](deploy.md#データを消す-migration00360047)の一覧と合わせる。`src/site/no-email-leak.test.ts` は、設定と運営の招待の一覧のほかのどのページ・API・MCP の応答にも、メールアドレスとその MD5・SHA-256 が出ないことを確かめる(本人の書き出しと `get(account)` は、本人のアドレスだけを含み、ほかの人のものは含まない)。`src/site/integration-lang.test.ts` は、第二スコープの画面が日本語と英語の両方で出ることを確かめる。`src/uploads/api.test.ts` は全 migration を隔離したローカル D1 に適用して、新規作成、再送による credential 更新とファイル一覧の修復、容量・同時セッション・開始回数の制限、不正な保存データの拒否を検証する。作者の session は、メールのコードでの実際のログイン(コードは送信箱から読む)で作り、D1 のクエリは実行する。ファイル受信から配信までは、[ローカルのアップロード確認](f01-local-slice.md#ローカルで確認する)も実行する。

テストの通常の fixture・更新・件数確認も、`src/db/schema.ts` を参照する Drizzle の query builder を使う。旧スキーマへの投入、PRAGMA・SQLite のメタ情報、型では表せない不正データの投入には `sql` と `run/get/all` を使う。D1 の Proxy に残る `prepare`・`batch` は、競合や故障を注入するための driver の観測箇所である。

Drizzle 0.45.4 の D1 driver は、パラメーター付きの `SQLiteRaw` を `batch` に入れると `stmt.bind` の参照で失敗する。通常のクエリは型付き builder で batch にし、旧スキーマのパラメーター付き fixture は `run` で投入する。migration ヘルパーはパラメーターのないチェックイン済み SQL を `sql.raw` で渡し、ファイル単位の batch と原子性を維持する。ヘルパーは `;` で文を分けるので、migration のコメントに `;` を書かない(`CREATE TRIGGER ... END` の本体の `;` は、1 つの文として扱う)。値を文字列に埋め込んでこの制約を回避しない。`src/db/test-migrations.test.ts` が実 D1 で migration の範囲・順序・失敗時のロールバックと raw batch の制約を確認する。

## データベースを変えたら

[データベースの ER 図](er-diagram.md)は、`migrations/` から生成する。手で編集しない。

1. `pnpm exec cf d1 migrations create <name>` で migration を足す。
2. 新しい表は、`scripts/er-domains.mjs` の `DOMAINS` で、どの図に入れるかを決める。どの図にも入らない表があると、生成もテストも失敗する。
3. `pnpm db:er` で図を生成し直す。
4. 変わった `docs/dev/er-diagram.md` を、migration と同じ commit に入れる。

`pnpm db:er:check` は、commit 済みの図が migration から生成した結果と同じかを確かめる。違えば終了コード 1 で、直し方を示す。同じ確認を `scripts/er-generate.test.mjs` が行うので、図を生成し直し忘れると、CI の `pnpm test:coverage` が失敗する。図は、migration を空の SQLite(Node の `node:sqlite`)に順に適用して読むので、`src/db/schema.ts` の宣言とは独立している。

## 変更を確認する

作業中は、変更した動作を確かめるテストファイルを指定する。純粋関数のテストは依存をインストールした直後から実行できる。生成物を使うテストは先に `pnpm build` を実行し、ブラウザーテストには Chromium を用意する。

| 変更・確認したい動作 | ローカルでの実行例 |
| --- | --- |
| タイトルの取り出し | `pnpm test:pure src/uploads/title.pure.test.ts` |
| 保存ファイルの R2 配信 | `pnpm test src/preview/stored-file-store.test.ts` |
| 部品のコンパイル後の構造 | `pnpm test components/ArticlePageFrames.ir.test.ts` |
| トップページのブラウザー操作 | `pnpm test src/site/home-page.browser.test.ts` |
| ドキュメントの構成とリンク | `python3 scripts/check-docs.py` |

Worker の設定は、`cloudflare.config.ts`(`cf` と Cloudflare の Vite plugin が読む形)にある。[Cloudflare の道具を `cf` に揃える設計](cloudflare-cli.md)で、設定をここに 1 つにまとめた。本番の名前、経路、D1、R2、制限、Access の値は、`scripts/release-flow.test.mjs`(REL-AC1)が固定している。`cloudflare.config.ts` は、既定の mode が本体の Worker で、mode `service-assets` が、前のリリースの資産を R2 から返す Worker である。資産のディレクトリは設定には書かず、Vite の `publicDir` で決める(段階 3)。

Worker は、Vite と Cloudflare の Vite plugin で build できる(`vite.worker.config.ts`)。先に `pnpm build` で、配る資産(`public/`、`dist/service-assets/`)を作る。そのあと `pnpm build:worker` が本体の Worker を、`pnpm build:worker:service-assets` が前のリリースの資産を返す Worker を、`.cloudflare/output/v1` に書く。この置き場は 1 つなので、2 つの Worker は続けて(同時でなく)build する。Worker のコードは minify し、モジュールごとに source map を横に出す。`cf deploy` はこの map もアップロードするので、本番のスタックトレースは元のファイルと行で読める。配る資産には map を出さない(公開されるため)。`pnpm check:worker-build` は、2 つを順に build し、それぞれ `cf deploy --prebuilt --dry-run`(認証も通信も要らない)を通して、Worker の名前と資産の数と、build が書いた束縛が `cloudflare.config.ts` と同じこと、Worker のモジュールごとに source map があることを確かめる。CI がこれを動かす(CFC-AC4、CFC-AC6)。監視の Worker(`watcher/`)は、`pnpm check:watcher-build` が、2 つの mode を同じように build し、dry-run を通して、名前、Cron、`WatchState` の宣言、束縛が `watcher/cloudflare.config.ts` と同じことを確かめる(CI が動かす)。本番の配信は、リリースのスクリプトが `cf deploy --prebuilt` で行う([本番に反映する](deploy.md))。

手元の D1 に SQL を流す script は、`scripts/local-d1.mjs` の `executeLocalSql(sql, { persistTo })` を使う(`demo-citations.mjs` が最初で、ほかの script は続く)。SQL を文に分け(`scripts/sql-chunks.mjs`)、90,000 バイト以下の塊にして、塊ごとに `cf d1 raw <データベースの ID> --local --persist-to <状態の置き場> --sql <塊>` を呼ぶ。ID は `cloudflare.config.ts` の `DB` から読む。`--sql` の長さに上限があるので、1 つの引数に大きな SQL を渡さない。置き場は、開発サーバーが使うものを `SLIDE_PERSIST_TO` で渡す。既定は持たず、渡さないと、渡し方を示して止まる(開発サーバーが見ない D1 に、黙って書かないため)。途中で失敗したら、何番目の塊かを出して止まる。`CREATE TRIGGER` は、文の中に `;` があるので、分けられない(エラーにする)。

D1 や R2 を使うテストは、`src/test-platform.ts` の `getPlatformProxy()` から、`cloudflare.config.ts` の Worker のバインディングをメモリ上の Miniflare で受け取る。別の道具の API は使わない。どの Worker かは `mode`(`production` が既定、`service-assets`)で選ぶ。ほかの Worker が要るテストは、`worker` に、`cf/config` の `bindings` で組んだ Worker を渡す(assets を持つなら `assetsDirectory` も要る)。知らないモードは、断る。`.dev.vars` は読まないので、`env` はどの手元でも同じになる。バインディングを Miniflare の設定にする処理は純粋で(`src/worker-config.ts`)、テストが組み立てない種類のバインディング(KV、Queue、サービスなど)があると、テストはその名前と種類を出して止まる。設定の値を読むテストは、`src/test-worker-config.ts` の `resolvedWorker()` と、`src/worker-config.ts` の `rateLimitOf()`・`variableOf()`・`variablesOf()` で読む。監視の Worker の設定(`watcher/cloudflare.config.ts`)は、そのテスト(`watcher/src/independence.test.ts`)が同じ形で読む。`miniflare` は、`cf` と `@cloudflare/vite-plugin` が持つ版(2 つは同じ版を exact で持つ)と同じ版に固定してあり(`package.json` と `pnpm why miniflare` で確かめる)、どちらかを上げるときは一緒に上げる。テストと開発サーバーで、同じ `workerd` が動くようにするためである。

BarefootJS の IR テストは、コンポーネントの TSX をコンパイルし、読み込み中と取得後の各分岐にどの要素や属性があるかを確かめる。どの層で何を確かめるかと、ブラウザーテストの書き方は、[設計の決まり](architecture.md#どの層で確かめるか) にある。

複数の worktree で同時に作業できるように、ローカルの既定の並列数は Vitest の起動1回につき、`pnpm test:pure` は最大2ワーカー、`pnpm test`・`test:non-pure`・`test:coverage` は最大1ワーカーとする。上限設定が入っていない worktree でも、たとえば `VITEST_MAX_WORKERS=1 pnpm test src/preview/stored-file-store.test.ts` でその実行を1ワーカーにできる。GitHub Actions はランナーごとに Vitest の既定の並列数を使う。

通常の Chromium 実行でブラウザーテストを複数指定すると、最初にブラウザーを必要とするファイルが Chromium を起動し、同じ Vitest 実行中のファイルがそれを共有する。テスト名の列挙だけなら Chromium は起動しない。テストファイルは個別に接続し、Cookie やストレージはブラウザーコンテキストごとに分離する。1ファイルだけを実行する場合と、Firefox・WebKit を指定した場合は各ファイルが直接ブラウザーを起動する。

PR の最新コミットの CI で全テストとカバレッジを確認する。全件実行時だけ起きる不具合やカバレッジ低下をローカルで調べるときは、次の手順で CI 相当の検査を再現できる。

```sh
pnpm format:check
pnpm lint
pnpm build
pnpm exec tsc --noEmit
pnpm exec playwright install chromium
pnpm test:coverage
python3 scripts/check-docs.py
cccc .
```

`pnpm exec tsc --noEmit` は、`pnpm build` の最後に `cf workers types --no-include-runtime` が書く `.cloudflare/types/index.d.ts`(`Env` の型。`cloudflare.config.ts` から作る)を読む。このファイルは git に入れないので、`tsc` の前に `pnpm build` を動かす。`ctx.exports` の入口の名前の型は、設定ではなく `src/app/cached-entrypoints.ts` が、`src/app/worker-routes.ts` の export から導く。

`pnpm lint` は、oxlint で、必ず誤りか無駄になる書き方(`correctness` の規則)を調べる。リポジトリ全体で 1 秒かからず、`pnpm build` は要らない。使っていない import などは、`pnpm lint --fix --fix-suggestions` で消せる。1 回では消えきらないことがあるので、指摘がなくなるまで繰り返す。動作が変わる直し方も含むので、直したあとの差分を必ず読む。使う規則と、外した規則の理由は、`.oxlintrc.jsonc` にある。引数を使わないことが意図なら、名前を `_` で始める。わざと規則を破る行には、`// oxlint-disable-next-line <規則> -- <英語の理由>` を直前に置く。要らなくなったこの指定も、指摘になる。

`pnpm format` で oxfmt による整形を行う。生成物とドキュメントは整形対象から除外している。ブラウザ回帰テストには Chromium が必要で、CI は `pnpm exec playwright install --with-deps chromium` で実行環境を用意する。その前に `scripts/prefer-fast-mirror.sh` が、要る OS のパッケージを 40 秒の上限で取っておき、間に合わなければ、runner の 1 番目の Ubuntu の配布元を最後に回す(遅いまま使うと、フォントの取得に 10 分ほどかかることがあった)。共有 URL の viewer のテストは、`pnpm exec playwright install webkit firefox` の後に `BROWSER=webkit pnpm exec vitest run src/share/viewer.browser.test.ts`（`firefox` も同様）で他の engine でも動かせる。プロフィール画像をブラウザで縮めるテスト(`src/profile/picture-auto.browser.test.ts`)と、付箋のテスト(`src/share/notes-beside.browser.test.ts`、`src/share/delete-viewer.browser.test.ts`)も同じ方法で動かせる。CI は別の job で、両方の engine で、これらを動かす(PR では原則として省き、main では毎回)。

`pnpm test:coverage` は全テストを実行し、カバレッジを測る(`pnpm test` は測らずに実行する)。対象はリポジトリの TypeScript(`src/`、`components/` など)と `scripts/` の `.mjs` で、テストから読み込まれないファイルも 0% として数える。テスト、テスト用の補助、設定ファイル、生成物、子プロセスや手で動かす script(`upload.mjs`・`verify-upload.mjs`・`demo-citations.mjs`・`demo-scope4.mjs`)を除く。ブラウザで動く `public/` の script は測らない。`vitest.config.ts` の `thresholds` は目標ではなく下限で、計測値のすぐ下に置く。変更によってこの値を下回ると CI が失敗する。

CI は純粋関数のテストを専用ジョブで実行する。残りのテストは Vitest の `--shard` で 12 組に分け、別々の runner で並列実行する。純粋テストのジョブではビルドと Chromium のインストールを省き、カバレッジ計測時の JSX 変換には他のジョブと同じ設定を使う。`Build, types and tests` は全 13 件の blob レポートがそろったことを確かめ、`--merge-reports` で統合して全体のカバレッジ下限を検査する。

12 組への分け方は、ファイルごとの所要時間で決める(`scripts/shard-plan.mjs`)。CI の時間は、いちばん遅い組で決まるためである。所要時間は `scripts/shard-times.json` にある。テストだけで 12 秒以上かかるファイルを載せ、載っていないファイルは、どれも同じ短い時間とみなす。テストを足す・消す・名前を変えるときに、この一覧を直す必要はない。組の時間の差が目立ってきたら(目安は、いちばん遅い組といちばん速い組の差が 2 分)、`node scripts/shard-times-run.mjs` で、`main` の直近 5 回の CI のログから作り直す。

- 下回ったときは、足した処理のテストを書く。変更を通すために下限を下げない。
- 処理を消した結果として割合が下がり、テストで補えないときは、下げる理由を PR に書いて下限を直す。
- カバレッジが 1 ポイント以上上がったら、下限も上げる。

下限は CI(Linux)の計測値から決める。2026-11-16 の CI の計測値は、statements 93.47%、branches 89.98%、functions 87.69%、lines 94.13%。macOS では分岐がいくつか違って数えられ、statements 93.51%、branches 90.1%、lines 94.17% になる。ファイルごとの値は `coverage/coverage-summary.json` に出る。

`cccc` は [moznion/cccc](https://github.com/moznion/cccc) の v1.8.6 を使用する。設定は `cccc.toml` にまとめ、TypeScript・JavaScript・Python の関数単位で Cognitive Complexity が15を超えると CI を失敗させる。テストも計測対象とし、依存・生成物は Git の除外設定と明示設定で対象外にする。ファイル全体の合計や関数外の処理には、この閾値を適用しない。

PR の変更がドキュメントだけ(`docs/` の `*.md` と `*.canvas`、ルート直下の `*.md`、`.agents/` の `*.md`。名前を変えたファイルは、元のパスも数える)なら、テスト、ビルド、Firefox・WebKit の確認、Cognitive Complexity の検査を省く(`ci.yml` の `changes`。判断は `scripts/ci-scope.mjs`)。`Build, types and tests` は、省いたことを示して成功する。テストが読む `docs/dev/er-diagram.md` と `docs/dev/deploy.md` を変えたときは、省かない。main への push では、いつもすべてを実行する。

Firefox・WebKit の確認(`Viewer on firefox`・`Viewer on webkit`)は、PR では原則として動かさず、省いたことを示して成功する。merge の後の `main` の CI では毎回動くので、`main` の CI が通ることを必ず見る。落ちていたら、直すまでリリースしない。PR でも動くのは、リリース PR(`CHANGELOG.md` を変える)と、この 2 つの job の動かし方を変えるとき(`ci.yml`、依存パッケージ、ルートの設定など。`scripts/ci-scope.mjs` の `ENGINES`)である。Safari だけの不具合を直すときなど、merge の前に確かめたいときは、`gh workflow run ci.yml --ref <ブランチ>` で、そのブランチのすべての確認を動かす。

PR に新しいコミットを push すると、同じ PR で前のコミットの CI が実行中なら、それを止めて新しいコミットで実行し直す(`ci.yml` の `concurrency`)。main への push はコミット SHA ごとに独立したグループで検査する。続けて merge しても待機中の別のコミットの検査が取り消されず、各 merge と、本番に反映するコミットの結果を個別に確かめられる。

### 遅いテストの警告と時間切れ

遅いだけのテストでは CI を止めず、止まったものだけを失敗にする。`scripts/slow-test-reporter.mjs` が Vitest のレポーターとして所要時間を見て、しきい値を超えたものを警告する。警告は GitHub Actions では annotation、`pnpm test` では実行の最後の行に出る。しきい値は `scripts/slow-tests.mjs` にある。

| 対象 | 警告(CI は通る) | 失敗(CI が落ちる) |
| --- | --- | --- |
| 上限を渡さないテスト | 本体が予算の 5 秒の 50%(2.5 秒)以上。`beforeEach`・`afterEach` の時間は除く | `testTimeout` の 25 秒を超えたとき |
| 上限を渡したテスト | 本体が渡した上限の 50% 以上。同上 | 渡した上限を超えたとき |
| フック(`afterAll(() => platform.dispose())` など) | 10 秒以上 | `hookTimeout` の 60 秒を超えたとき。フックに上限を渡したときは、その値 |

- テストの予算の 5 秒は、以前の `testTimeout`(Vitest の既定)である。CI が混んだときに数 % 超えるだけで落ちていた。25 秒はその 5 倍で、止まったと判断する値である。テストに 25 秒を渡すと既定と見分けられないので、渡さない。
- テストの 50% は、2026-11 の main の CI の実測で、約 6,600 件のうち 1 回の実行で 5〜8 件が超える値である(この実測はフックの時間を含むので、警告はこれより少ない)。予算を使い切りそうなテストだけが出る。
- フックの 10 秒は、以前の `hookTimeout`(Vitest の既定)である。CI が混んだときの dispose が時々これを超え、テストが全部通ったシャードを落としていた(#546)。60 秒はその 6 倍で、遅いのではなく止まったと判断する値である。
- 警告は 1 回の実行につき、予算(フックは 60 秒)に近い順に 10 件まで出す(GitHub が 1 つの step で表示する数)。残りは件数だけを出す。
- 警告が続いて出るテストは、上限を延ばす前に、遅い理由を調べる。しきい値を変えるときは、根拠の実測をここに書く。
- `expect.poll` の既定の上限は 10 秒である(`vitest.config.ts` の `expect.poll.timeout`。Vitest の既定は 1 秒)。POST の往復や再描画を待つ poll には、CI が混んだときに 1 秒では足りないことがある(#1166 は、poll の時間切れ `Matcher did not succeed in time` で落ちた。どの poll かは、まだ確かめていない)。poll は期待が満たされればすぐに終わるので、通るテストは遅くならない。10 秒は、遅いのではなく止まったと判断する値である。

## GitHub Actions の依存を変更する

action のタグは workflow に記載し、実行するコミットと推移依存は `.github/workflows/actions.lock` で固定する。workflow の追加や `uses:` の変更後は、認証済みの GitHub CLI で lockfile を生成し直す。

```sh
gh extension install github/gh-actions-lock --pin v0.4.1
gh actions-lock
gh actions-lock --verify
```

lockfile は手で編集せず、workflow と一緒にコミットする。CI の `Workflow lockfile` ジョブが全 workflow の依存と固定したコミットの出所を検証する。ネットワークなしで依存の記載漏れだけを確認する場合は `gh actions-lock --verify-local` を使う。

Dependabot が GitHub Actions の更新を毎週確認し、action のバージョンと対応する lockfile を同じ PR で更新する。lockfile の `commit` の変更をレビューし、`owner_id` や `repo_id` が変わる場合はリポジトリの移転などの理由を確認する。外部の reusable workflow を追加する場合、呼び出し先自体は lockfile の対象外なので `jobs.<job_id>.uses` を引き続き完全な SHA で固定する。

仕様と更新方法は [GitHub の workflow lockfile 導入手順](https://docs.github.com/en/actions/how-tos/secure-your-work/lock-workflow-dependencies)を参照する。

## 不安定なテストの issue を追跡する

担当者が `flaky` ラベルを作り、題名が `flaky:` で始まる既存の issue に付ける。
題名または本文には、対象テストの受け入れ条件 ID または `src/` からのテストファイルのパスを書く。
「Flaky watch」は main への push で CI が失敗したときと、PR の同じコミットで失敗した CI の再実行が成功したときに、失敗ログと一致する issue に実行 URL と `<!-- flaky-watch:reproduced -->` をコメントする。閉じていれば再開する。

毎日、最後のマーカー付きコメント（初回は issue の作成時刻）から丸 7 日が過ぎた issue を閉じる。
手動でこの確認を実行するには、GitHub の Actions で「Flaky watch」を開き、「Run workflow」で main を選んで実行する。
