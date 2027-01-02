# slide の開発方針

slide は、HTML スライドを公開・共有・販売するサービスで、開発中である。
BarefootJS と Hono を使い、Cloudflare Workers・D1・非公開の R2 で動かす。

## 設計の原則

- **純粋関数を優先する。** 出力は、明示した入力だけで決める。データベース、
  ストレージ、ネットワーク、時刻、乱数、変更可能な状態は、それを必要とする
  境界に置く。
- **純粋な処理と副作用を、ファイルで見分けられるようにする。** 検証・変換・
  方針の判断は、リクエストの処理や永続化と分ける。現在のアップロードのコード
  では、`src/uploads/inventory.ts`・`limits.ts`・`content-policy.ts` が純粋な
  処理や定数を持ち、`api.ts` が HTTP・D1・R2 を扱う。
  新しい純粋な処理が独立した責務を持つなら、ハンドラーや状態を持つ
  コンポーネントから取り出す。層とファイル名の決まりは
  [設計の決まり](docs/dev/architecture.md) にある。
- **純粋関数の責務を狭くする。** 1 つの関数に 1 つの責務を持たせる。検証・判断・
  書き込みを 1 つの関数に混ぜず、小さな変換を組み合わせる。具体的な必要が
  ないのに、層や抽象を足さない。
- **有効な状態だけを型で表す。** 持つデータが違う状態は、判別可能な union で
  表す。矛盾した組み合わせを許す、無関係なフラグや省略可能なフィールドを
  使わない。型は、できるだけスキーマから導出する。
- **境界で検証する。** リクエスト、外部からの応答、設定、保存済みのデータは、
  信頼できない入力として扱う。業務の規則を適用する前にドメインの型へ解析し、
  純粋な処理の中で同じ検証を繰り返さない。
- **まず動く一切れを作る。** 試してレビューできる、具体的な利用者の操作を
  1 つ実装し、フィードバックを受けて磨く。試作を計画中の全機能へ広げず、
  後に回す作業は明示する。

## UI コンポーネント

- 入力、選択、候補一覧など、利用者の操作で状態が変わる再利用 UI は、
  `components/` の BarefootJS `'use client'` TSX コンポーネントとして実装する。
  状態と表示の更新はそのコンポーネントが持つ。Hono はリクエストを処理し、
  検証した値を props として渡す。ワイヤーフレームの手書き JavaScript は
  操作の見本に使い、本実装ではこの構成に移す。
- 部品を足すときは、BarefootJS の registry([ui.barefootjs.dev](https://ui.barefootjs.dev))から始める。
  `bf search <言葉>` で探し、`bf add <部品>` で `components/ui/` に取り込み、[DESIGN.md](DESIGN.md#部品) の見た目に直す。
  registry にないものだけを自分で書く。手順は [新しい見た目への移行](docs/dev/redesign.md#registry-の部品を取り込む) にある。
- 状態を持たない再利用 UI(メニュー、カード、フッターなど)も、`components/` の
  BarefootJS のコンポーネントで表してよい(#1013)。状態もイベントハンドラーも
  `ref` も持たない部品には `'use client'` を付けない。統一のためだけに
  `'use client'` を足さない。`'use client'` の部品からも使う共有の部品は、
  当面 `'use client'` のままにする(BF003、piconic-ai/barefootjs#4157)。
  置き場所と、触れてよいものは [設計の決まり](docs/dev/architecture.md#ui-の部品components) にある。
- 画面を作る、または並びを変える PR には、その画面の HTML のモックを、PR Artifact
  (`gh pr-artifact publish`)で付ける。リポジトリには入れない。作り方は
  [新しい見た目への移行](docs/dev/redesign.md#モック) にある。
- PR の確認にはコンポーネントのソースと、ビルドした画面で入力・選択などを
  通した結果を示す。実装例と検証方法は[開発手順](docs/dev/development.md#コンポーネントを調べる)にある。

## テストとデバッグ

- ドメインの処理を足す、または変えるときは、典型的な入力に加えて、不正な入力、
  境界値、空の値、矛盾した状態などの意地悪な場合も確かめる。期待する動作は
  Given-When-Then で表し、実装の詳細ではなく、外から観測できる結果を検証する。
- 純粋な処理には Vitest を使う。アップロードと永続化の動作は、ローカルの
  HTTP・D1・R2 で確かめる。CSP や iframe の隔離など、ブラウザの強制に依存する
  動作には Playwright を使う。既存の入口と検証コマンドは、
  [開発手順](docs/dev/development.md#変更を確認する)と
  [アップロードの確認手順](docs/dev/f01-local-slice.md#ローカルで確認する)にある。
- 確かめたいことを観測できる、いちばん下の層でテストする。ブラウザーテストは、
  利用者の操作ごとに主な流れを 1 つ通す。分岐と組み合わせは、結果がブラウザー
  でしか見えないものを除き、下の層で確かめる。
  固定の時間を待つテストを足さない。層の表と、揺れにくい書き方は
  [設計の決まり](docs/dev/architecture.md#どの層で確かめるか)にある。
- ローカルではエージェントごとに変更に関係するテストファイルを指定して実行する。
  純粋関数は `pnpm test:pure <ファイル>`、統合・ブラウザーテストは
  `pnpm test <ファイル>` を使う。全件とカバレッジは PR の最新コミットの CI で確認する。
- 報告された不具合は、コードを変える前に再現する。同じ判断を共有する近くの
  入力と操作も確かめ、原因を直し、観測した動作の回帰テストを残す。
- モックで成功させた結果を、実際の連携が動く根拠にしない。その確認が何を
  通しているか、手動や外部での確認が必要なものとして何が残っているかを
  明記する。
- `'use client'` の部品を変える前に、`bf debug graph <部品>` で signal と DOM の
  対応を見る。出力は `head` で切らずに全部読む。依存関係の図は出力の後半にある。
  これはソースから読んだ静的な対応で、実行時に何が起きたかは示さない。
  部品の不具合は、ブラウザで再現し、生成されたコード(`public/components/`)を
  読んで原因を確かめる。手順は `inspect-component` skill
  (`.agents/skills/inspect-component/SKILL.md`)にある。
- フレームワークの回避策を足す前に、インストール済みの `bf` のドキュメントを
  確かめ、ブラウザで不具合を再現する。静的解析だけでは、実行時の不具合を
  証明できない。

## 計画と変更

- 何を作るかは仕様(`docs/features/`)に、どの単位で作るかは issue に書く。
  受け入れ条件は仕様だけに書き、ID(`F17-AC3`)で指す。書き方は
  [仕様と issue の決まり](docs/dev/planning.md) にある。
- 計画を作る前に、開いている issue と閉じた issue を検索する。同じ成果を扱う
  issue があれば、それを更新する。
- 計画は日本語で書き、利用者の状況、ゴール、範囲、範囲外、進め方、対象の
  受け入れ条件(仕様の ID)を含める。自動で確かめることと、人が判断することを分ける。固まって
  いないアイデアは、わかっていることと未決事項を記録する。
- 仕様に未決事項が残っているところは、推測で作らない。依頼者に相談する。
- issue を実装するときは、本文とコメントをすべて読み、その範囲に従い、実装の
  PR をリンクする。受け入れ条件や人の確認が残っている間は、issue を閉じない。
- 1 つの commit は、1 つの動作またはリファクタリングに絞り、それを確かめる
  テストを含める。
- 整形には oxfmt、書き方の検査には oxlint を使う。検証コマンドは
  [開発手順](docs/dev/development.md#変更を確認する)に従う。
- 生成物を手で編集しない。元のソースを変えて、生成し直す。

## ドキュメント

- この AGENTS.md は、エージェントの起動時に読み込まれる。作業の途中で開き直さない。リンク先の文書は、作業に関係する節だけを読む。
  `docs/dev/architecture.md` のような長い文書は、全体を `cat` や `Read` で読まない。見出しの一覧(`outline <文書>`、または `rg -n '^#' <文書>`)で節の行範囲を調べ、その節だけを読む(例: `outline docs/dev/architecture.md 'ルートはファイル'`)。
- ルートの一覧、あるルートを使っている場所とテスト、ハンドラーは、`node scripts/routes.mjs`(`--help`)で調べる。
- 機能がどの部品でできているか、ある部品がどこから使われているかは、`node scripts/components.mjs`(`--help`)で調べる。
- ページで使われている CSS のクラスと、生の `<button>`・`<input>` などの数は、`node scripts/classes.mjs`(`--help`)で調べる。
- README.md は、プロジェクトの短い説明と、ドキュメントへのリンクにとどめる。
- セットアップ、コマンド、構成、検証は [開発ガイド](docs/dev/index.md) を読む。
  技術文書は docs/dev/ に置く。
- 画面を作る・変えるときは [DESIGN.md](DESIGN.md) に従う。
- ドキュメントは日本語で、コードのコメントは英語で書く。依頼者とのやりとりは、
  丁寧な日本語で行う。
- 機能の範囲と実装の順序は、[ストーリーマップ](docs/story-mapping.canvas)で
  管理する。機能は具体的な利用場面で説明し、リンクには番号だけでなく機能名を
  使う。

## GitHub の操作

- 標準の gh サブコマンドと REST API を優先する。GraphQL を直接使うのは、
  必要な場合に限る。
- 依頼者の許可なしに、pull request を merge しない。開発中のあいだ、
  依頼者は `main` への merge を開発ループに任せている(2026-11-16)。その条件と
  手順は `dev-loop` skill(`.agents/skills/dev-loop/SKILL.md`)にある。
  条件を満たさないときは、依頼者に確かめる。
- 本番に反映するのは、tagpr のリリース PR を merge したときだけである。
  リリース PR の merge は、依頼者だけが行う。エージェントは、リリース PR を
  merge せず、deploy せず、タグと `release` ブランチを作らず、動かさない。
  `main` に merge しても、本番は変わらない。流れと、依頼者が merge の前に
  見るものは [本番に反映する](docs/dev/deploy.md) にある。
- 作っている途中の画面を依頼者に見せるときは、[プレビュー専用の置き場所](docs/dev/preview-site.md)
  に置く(`pnpm deploy:preview-site`)。本番とは別の Worker で、依頼者がエージェントに
  任せているのは、この Worker への反映だけである。

## GitHub のレビュー

- pull request のレビュー、コメント、返信は日本語だけで書く。英訳を添えない。
  コードの識別子と、引用したコードは変えない。
- レビューのスレッドを resolve・unresolve しない。スレッドの解決は、
  リポジトリの所有者が管理する。

## 規則と検査の対応

規則のうち、機械で検査しているものを示す。検査のない規則は、レビューで
確かめる。規則を足すときは、検査できるかを先に考える。

| 規則 | 検査 |
| --- | --- |
| oxfmt で整形する | CI の `pnpm format:check` |
| 使っていない import・変数・引数や、必ず誤りか無駄になる書き方を残さない | CI の `pnpm lint`(oxlint。規則は `.oxlintrc.jsonc`) |
| アプリのソースで手書きの Custom Element を登録しない | CI の `scripts/component-boundary.test.mjs`。状態を持つ UI の置き場所と状態の持ち主は、PR のソースと動作確認で見る |
| 型が合う | CI の `pnpm exec tsc --noEmit` |
| ファイル名が表す層の外に触れない(既知の例外は減らすだけ)。`components/` のサーバーコンポーネントは、pages の層と同じ決まりで見る | CI の `pnpm test:coverage`(`scripts/layers.test.mjs`) |
| 純粋関数のテストを `*.pure.test.*` に分け、実行環境への依存を持ち込まない | CI の `pnpm test:coverage`(`scripts/pure-test-layout.test.mjs`) |
| ブラウザーに届く JS に、zod・drizzle-orm・better-auth を入れない | CI の全件のテスト(`scripts/client-imports.test.mjs`)。client の部品と `vite*.config.ts` の入口から import をたどる。`import()` と、ほかの大きなパッケージは見ない |
| テストのカバレッジを下げない | CI の `pnpm test:coverage`(下限は `vitest.config.ts`) |
| 関数の Cognitive Complexity は 15 以下 | CI の `Cognitive complexity`(`cccc.toml`) |
| 受け入れ条件に、機能番号の合う、重複しない ID がある | CI の `Documentation`(`scripts/check-docs.py`) |
| feature の文書に必須の見出しがある。ストーリーマップと対応する | CI の `Documentation`(`scripts/check-docs.py`) |
| README.md と docs/ のリンク先のファイルがある(見出しへのアンカーは見ない) | 同上 |
| 機能へのリンクには、番号だけでなく機能名を使う | 同上 |
| workflow の依存を lockfile で固定する | CI の `Workflow lockfile` |
| 自分で通信を始めるファイルは、行き先を記録したものだけ | CI の `pnpm test:coverage`(`scripts/outbound.test.mjs`)。行き先と、外部の URL を取りに行く口を通るかは、レビューで見る |
| 本番の Worker の名前・経路・D1・R2・Access の値を、意図せず変えない。`release` を進める job はタグのときだけ動き、force を使わない | CI の `pnpm test:coverage`(`scripts/release-flow.test.mjs`) |
| [プレビュー専用の置き場所](docs/dev/preview-site.md)の設定に、本番の D1・R2・ドメイン・route などを入れない | CI の `Pure tests`(`preview-site/config.pure.test.ts`) |
| `wrangler` の語を含むファイルを増やさない(一覧は減らすだけ。残るのは、`CHANGELOG.md`、過去の記録、Workers Builds が渡す変数の名前、この検査、`wrangler` を使わないと書く文書) | CI の全件のテスト(`scripts/wrangler-mentions.test.mjs`)。語の置き場は [`cf` に揃える設計](docs/dev/cloudflare-cli.md) にある |
| 固定の待ちを足さない(既知の一覧は減らすだけ) | CI の `pnpm test:coverage`(`scripts/fixed-sleeps.test.mjs`)。`src/`・`components/`・`scripts/`・`watcher/`・`preview-site/` のテスト(`*.test.*`、`*.spec.*`)と補助ファイル(`test-*.ts`、`*-test-support.ts`)で、`waitForTimeout`、タイマーだけで解決する `Promise`、`timers/promises` の `setTimeout` を数える。自作の待ち関数は定義で一度だけ数える。`page['waitForTimeout']` などの別表記と、同じファイルで待ちを一つ消して別の待ちを足す変更は検出できない。これらはレビューで確かめる。 |
| ブラウザーテストは、ブラウザーでしか確かめられないものに絞る(数を増やすときは、PR の本文に理由を書く) | CI の `pnpm test:coverage`(`scripts/browser-tests.test.mjs`)。`*.browser.test.*`・`*.browser.spec.*` のファイルごとに、`it`・`test` とその変形(別名に入れたものを含む)の宣言を数え、記録と一致させる。ファイル名に `browser` を含まないテストが実ブラウザーを開く場合(`openTestBrowser` を使う `*.test.ts` など)と、ループで作られるテストの実際の数は検出できない。増えた数が下の層で確かめられないものかと合わせて、レビューで確かめる |
| `main` で 2 回以上落ちた揺れたテストは、issue を付けて隔離し、直したら戻す | CI の `pnpm test:coverage`(`scripts/quarantine.test.mjs`)。`scripts/quarantine.mjs` の一覧の各行が、実在するテスト・知られたエンジン・issue の番号を持つことを確かめる。入れる条件を満たしているか、直した PR で行を消したかは、レビューで確かめる |
| 画面に、生の `<button>`・`<input>`・`<textarea>`・`<select>` を書かず、`components/ui/` の部品を使う(まだ置き換えていない分の一覧は、減らすだけ) | CI の `pnpm test:coverage`(`scripts/raw-elements.test.mjs`)。`.tsx` の構文を読む。文字列で書いた HTML と、CSS のクラスだけでボタンに見せた要素は検出できないので、レビューで見る |
| ルートは `src/routes/` のファイルで、ハンドラーを `defineHandler` で書く(実行時に手書きで登録するルートはなく、例外の一覧は空。ビルド時に静的なトップを作る `homeSite` だけが手書き) | CI の `pnpm test:coverage`(`scripts/file-routes.test.mjs`、`scripts/route-handlers.test.mjs`)。`src/` の同じファイルで `new Hono()`・`createApp()` から作った app(`.use()` などをつないだものも含む)と、型が `Hono` の引数に登録したルートの、最後の引数を見る。別のファイルから読み込んだ app、別の名前の変数に入れ直した app、型の別名や分割代入で受けた引数への登録と、別のファイルで作ったハンドラーを渡すルートは検出できない。これらと、`response` の schema の有無は、レビューで確かめる。 |
| viewer が Chromium・Firefox・WebKit で動く | CI の `pnpm test` と `Viewer on firefox`・`Viewer on webkit`(この 2 つは、`main` とリリース PR で動く。ほかの PR では原則として省く。範囲は `scripts/ci-scope.mjs`) |
