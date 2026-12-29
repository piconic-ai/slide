# 共有 URL と配信の実装設計

[URL を渡して読んでもらう](../features/f03-sharing.md) を scope1 で実装するための契約。公開状態・作者限定の閲覧・版ごとの origin は [公開管理の実装設計](f02-publication.md) を使い、ここでは共有 URL と読者向けの配信を扱う。全体の方針は [URL と HTML の隔離](design.md#url-と-html-の隔離) と [キャッシュの位置](design.md#キャッシュの位置) を参照する。

## handle

共有 URL の `@handle` は `accounts` の `handle` で、初めてログインした人が `/welcome` で自分で決めた値を記録する([メールのコードでログインする実装設計](f28-email-login.md#ハンドルの決まりと予約語d-26)。使える文字と予約語もそこにある)。ほかの利用者がすでに持つ handle と予約語は選べず、理由が出る。
handle は変えない。渡した URL が切れないことを優先する。handle は URL で deck を指すだけで、認可には使わない。退会すると handle も消え、再びログインすると `/welcome` で決め直す。改名への追随と旧名の予約（他人に渡さない）は複数の作者を受け入れる段階で扱う。

## 共有 URL

作者が登録した外部資料は、ハンドルの後に正規化した配布元のホスト名とパスを続ける。資料の query も共有先に含む。公開状態とリダイレクトは[外部スライドの実装設計](f47-author-external-slides.md)を参照。

`GET /@handle/slug` は管理 origin で、信頼する viewer を返す。`slug` は作者が決めた deck の名前(`decks.slug`)で、deck の鍵(`decks.id`)とは別である。viewer は版の題名（`<title>`、なければ slug）を表示し、作者のプロフィールへリンクする。版が description（`<meta name="description">`）を持つときは、題名と作者の下に表示する。共有 URL を貼られたサービスが題名と説明を出せるよう、`og:title`・`og:url`・`og:type`・`og:site_name`・`twitter:card` と、description があるときは `description`・`og:description` を出す。表紙の画像は `og:image` に出し、`twitter:card` は `summary_large_image` にする。表紙は、版が `<meta property="og:image">` でその版自身の画像ファイルを指すときはその画像（版の origin の URL）、指さないときはサービスが撮る 1 枚目の画像（[表紙の画像](#表紙の画像)）である。ページ番号つきの共有 URL(`/@handle/slug/6`)では、対象の版に限り、表紙の代わりにそのページを撮った画像を `og:image` に出す([ページの画像](#ページの画像))。

ログインの説明のページ（`/start`）と、リポジトリを連携するページ（`/my/slides/new`）はなくした。`GET /start` は `/` へ、`GET /my/slides/new` は `/my/slides` へ、だれが開いても 303 で送る。ログインのボタンは `/login` へ進む(戻り先を付けられる画面では `?to=` を付ける。トップ、設定、共有 URL、コミュニティの管理(`/my/communities`。F30-AC62)、コミュニティを作るページ)。ヘッダーの右側には、「ログイン」と、ベルとアカウントのメニューの両方を、だれにでも同じ HTML で入れておく。公開ページの初回 HTML にアカウント情報を入れず、どちらを見せるかは端末で決める(`.account` の `data-who`。F03-AC277)。ヘッダー(`src/site/header.tsx`)、1 つの `<main>`、フッターからなる共通の枠は `src/site/service-page.tsx` の `servicePage` が組み立て、規約、ヘルプ、エラー、見つからない共有 URL のページもこれを使う。`AccountMenu` が `GET /api/session`（`{ signedIn: false }` か `{ signedIn: true, login, handle, avatarUrl, unread }`、`no-store`）を読み、ログインしていなければ「ログイン」（`/login`）を見せる。ログイン中なら、お知らせのベル（`/notifications`。未読があれば点を付ける）と、プロフィール画像か login の頭文字のアイコンを見せる。ヘッダーはサービス名、「アップロード」(`/upload`)、ベル、アカウントのメニューの 4 つで、「スライドの管理」はメニューの中にだけ置く。「アップロード」は、ログインの有無によらずサーバーが書く。viewer と `/upload` では書かない(`servicePage` の `upload: 'none'`。F03-AC220)。アイコンは見た目 36px、押せる範囲 44px で、押すとメニューが開き、プロフィール（`/@handle`、ハンドルがあるとき）、スライドの管理（`/my/slides`）、コミュニティの管理（`/my/communities`。F30-AC63）、アクティビティ（`/my/activity`）、設定（`/settings`）、言語の切り替え(`LanguageRow`。サーバーが描いた行を、子として受け取る)が並ぶ。メニューは外側のクリックと Escape で閉じ、開いているかどうかを `aria-expanded` で示す。直前の答えはその browser の `localStorage`（`slide:session`）に置き、次のページでは答えを待たずにそれを描いてから、新しい答えで直す。毎回遅れて現れるのを避けるためで、置いた値は描画の手がかりにしか使わない。部品が動き出すのは、スマホでは最初の描画の 1 秒ほどあとになるので、`src/site/known-account-client.ts` が、描く前に当てる。`<head>` で、スタイルシートより先に読む、1 KB ほどの独立したファイルである(`src/site/known-account.tsx`。`vite.config.ts` の `BEFORE_PAINT`)。部品は同じ値から始まるので、当ててあったものを変えない。ログアウトは、設定の「アカウント」の、いまの端末の行の form である。`AccountMenu` が送信を止めて、同じ宛先へ `fetch` で POST し、成功してから、置いた値と付箋の書きかけを消し、トップを開く(F28-AC112)。失敗したときは、どちらも残す。ログアウトを送っている間と、成功した後に届いた `/api/session` の答えは、描画にも保存にも使わない(ログイン中だった時点の答えが、消した値を書き戻さないようにするため)。別のタブで遅れて届いた答えが新しい値を上書きすることは、防いでいない。script が動かない環境では、form がそのまま送られる。退会の form を送るときも、置いた値を消す。停止中の作者に見せるページ(`account: 'none'`)は、ヘッダーにアカウント欄を出さない。停止中は `/api/session` が 403 を返すので、欄を出すと「ログイン」や古いメニューが描かれるためである。初めて開いたときに答えが読めなければ「ログイン」を出し、すでに描いたものがあれば残す。script が動かない環境には `<noscript>` で「ログイン」を出す。この request とプロフィール画像のために、共通の枠を使うページの CSP は `script-src 'self'`、`connect-src 'self'`、`img-src 'self'` を許す（`SHELL_SOURCES`)。

自分のものを管理する画面は `/my/` の下に置く。スライドの管理は `/my/slides`、スライドの編集とその form は `/my/slides/:deck/...`(`src/app/routes.tsx` で `deckForms`・`articleForms`・`publicationForms` を `/my/slides` に登録する)、コミュニティの管理は `/my/communities` である。2026-11-26 に `/slides` と `/communities/manage` から移した。古い URL には何も登録せず、404 になる。転送は置かない(F03-AC173、[コミュニティをつくる](../features/f30-communities.md) の F30-AC64)。API(`/api/slides/...`)は変えていない。`/robots.txt` は `/my/` をまとめて disallow する。

作者の設定は、1 項目が 1 ページである(F03-AC253)。項目の順と path は `SETTINGS_PATHS`(`src/site/settings-list.ts`)が 1 か所で持ち、一覧、ログインの戻り先(`src/auth/landing.ts`)、メールアドレスの検査がそこから読む。`GET /settings` は一覧で、プロフィールも描く。広い画面では横に並べて出し、狭い画面では CSS で隠す(F03-AC254)。どのページも `settingsPage`(`src/site/settings-shared-routes.ts`)が枠を描き、そのページに要るものだけを読む。プロフィール（表示名、自己紹介、場所、Web サイト、SNS のリンク、プロフィール画像）は [プロフィールとプロフィール画像の実装設計](f28-profile.md) にある。「アカウント」には、ハンドルとメールアドレス、ログインしている端末、退会を置く。ハンドルは変えられない。メールアドレスは自分にだけ見える。未ログインでは 401 でログインを促し、ログインすると同じページに戻る(F03-AC255)。

`GET /@handle` は作者のプロフィールで、本人が書いたプロフィール（[後述](#プロフィール)）と、その作者の一般公開中のスライドを、公開中の版を受け取った新しい順に最大 100 件並べる。名前の下の切り替えから、その人がフォローしている人(`/@handle/following`)とフォロワー(`/@handle/followers`)の一覧へ進める（[フォローの実装設計](f21-follow.md#フォロー中とフォロワーの一覧)）。トップページ（`/`）は、説明をしない。ページの見出し（`h1`）は、サービス名で、読み上げだけに出す。スライドを置く枠は、ファイルを重ねたときだけ出る（[トップに重ねて置く](f22-browser-drop.md#トップに重ねて置く)）。いつも見えるのは、集まりのポスター、「あたらしいスライド」、「あたらしい顔ぶれ」、「コミュニティ」である。どれも最初の HTML に載る(下の「トップページの共通部分は」の段落)。ポスターと「あたらしいスライド」に続きがあると、その下に「もっと見る」が出る。「あたらしいスライド」は、押すと、最後のカードの並びのキーで続きを最大 100 本読み、下に足す(`components/HomeSlides.tsx`、`src/site/home-slides.ts`。読み方は下の段落)。ポスターは、続きの HTML を受け取って、並びの後ろへ足す(`components/MorePosters.tsx`、`src/site/more-posters-client.ts`)。続きを読めなかったときは、出ているものを残し、ボタンの場所に失敗の文と「もう一度読み込む」を出す。作者の HTML はトップページで動かさない。表紙は 2 層で、題名を入れた面の上に [表紙の画像](#表紙の画像) の `<img data-cover>` を重ねる。画像が届くまでと、撮れなかったときだけ、題名の面が見える。枠は `aspect-ratio: 16 / 9` で大きさが決まるので、画像が届いても、カードの大きさは変わらない。読めなかった画像は `/share.js` が隠すので、題名の面が見え、壊れた画像の印は出ない。続きで足すスライドは応答の時点で決まらないため、CSP の `img-src` には `'self'` と配信ドメインの全ての版の origin（`https://*.<配信ドメイン>`）を許す。トップだけは、どのサイトの画像も許す(`https:`。縮められない表紙を、置いてある場所から読むため。F44-AC54、F44-AC57)。配信ドメインが未設定のときは、表紙は題名の文字だけになる。

どちらも共有 URL と同じ公開ポインタを読むので、一覧に出るのは共有 URL が viewer を返すスライドだけで、作者のみ限定公開・下書き・停止中・削除済みのスライドは出ない。作者本人が自分のプロフィールを開いても、読者と同じ要素を出し、作者向けの操作は置かない(F21-AC23)。誰も持たない handle は、未公開の資料と同じ 404 を返す。大文字・`%40`・末尾の `/` の表記は正規の `/@handle` へ 301 で転送する。

トップページの共通部分はビルド時に Hono の `toSSG` で生成する。日本語は `public/index.html`、英語は `public/_home/en/index.html` に置く。`GET /` では Worker が[画面の言語](i18n.md)を選び、集まりのポスター、「あたらしいスライド」の最初の分、「あたらしい顔ぶれ」、「コミュニティ」を D1 から読んで(`readContent`、`src/site/home-render-routes.ts`)、共通部分の決まった場所に描き入れる(`homeContent`、`src/site/home-content.tsx`)。最初の HTML に全部が載るので、JavaScript が無効でも、名前と表紙のすべてから先へ進め、JavaScript が動いても、並びは動かない(F44-AC48)。部品の script は共通部分が読み込むので、ビルドのときに、中身になる部品を 1 つずつ置いておく(`ONE_OF_EACH`、`src/site/home-page.tsx`)。匿名の HTML は `no-cache` と、言語別の共通部分と中身に対応する ETag で再検証し、ログイン Cookie のある応答は `private, no-store` とする。`/_home/` 以下は直接公開しない。

「あたらしいスライド」の API(`/api/public/slides`)は、クエリで件数と続きを受け取る(F44-AC13)。`limit` は 1 から 101 まで(「もっと見る」の 1 回の 100 件と、続きがあるかを知るための 1 件)。省くと、8 件を返す。続きは、最後に出したカードの並びのキー(`at`(初めて公開した時刻、秒)・`handle`・`slug`)で指し、そのカードより後に並ぶものだけを読む。読み飛ばした件数(OFFSET)で指さないので、間に新しい公開があっても、重ならず、抜けない。並びは、初めて公開した時刻の新しい順、同じ秒は handle、slug の順。キーの一部だけ、範囲の外の `limit`、形の合わない値は 400 で断る。クエリを組み立てるのは `src/site/home-more.ts`、読むのは `src/site/home-more-query.ts` である。

| 状態 | 応答 |
| --- | --- |
| deck の `public_deployment_id` が同じ deck の `ready` な deployment | 200 の viewer。その deployment の origin の `/` を iframe で開く |
| 下書き・停止中・存在しない deck・不正な表記 | 404 の「この資料は公開されていません」。どれも区別しない |
| プロフィールの URL で、存在しない handle・運営が停止したアカウント | 404 の「このページは見つかりません」。2 つを区別しない([アカウントの停止の実装設計](f17-suspension.md)) |
| `CONTENT_ORIGIN` が未設定・不正 | 同じ 404 |
| 大文字・`%40` などのエンコード・末尾の `/` を含む表記 | 正しい表記の URL へ 301 |
| `/@` 以下のそれ以外の path（`/@handle` だけ、余分な segment など） | 同じ 404 |

解決は `src/share/store.ts` の `readSharedDeployment` が、閲覧のたびに handle・deck・deployment を一つの join で D1 から読む。削除した deck は公開 pointer を持たないので、同じ 404 になる。版を置き換えると同じ URL が新しい deployment を開き、旧版の origin は F02 の認可で 404 になる。次の下書きは公開 pointer に載らないので、deployment ID を推測しても匿名では読めない。

応答は `Cache-Control: no-cache` で、停止や置き換えは次の閲覧から反映する。公開中の viewer（200）だけを検索対象にしてよく、`X-Robots-Tag` を付けない。404 やエラーは `noindex` にする。path の判定は request の生の path で行い、エンコードされた別表記を 200 で返さない。

共有 URL は接続元 IP ごとに `VIEWER_RATE_LIMITER`（毎分 5,000,000 回）で、版の origin への request は `CONTENT_RATE_LIMITER`（毎分 6,000,000 回）で数える。勉強会やイベントでは参加者が会場の同じ IP を共有するので、読者 10,000 人が 1 分の間に開ける上限にしている(F03-AC154。数え方は [サービスの基本の備え](service-basics.md#リクエスト頻度の上限))。

## プロフィール

プロフィールは本人が書く。表示名は `/welcome` で決め、自己紹介・場所・Web サイト・SNS のリンク(3 つまで)・プロフィール画像は設定で足す。D1 の `profiles`(主キーは利用者の id)に置き、検査は書き込みと読み出しの両方で同じ関数を通す。保存の列、入力の検査、プロフィール画像の順番(アップロードした画像、Gravatar、頭文字)と配信(`/avatars/<利用者の id>`)は [プロフィールとプロフィール画像の実装設計](f28-profile.md) にある。GitHub の公開プロフィールを写す仕組みは、第二スコープで取り除いた。

プロフィールには、プロフィール画像、名前（なければ `@handle`）、場所、Web サイト、SNS のリンクを出す。プロフィール画像はサービス自身が配るので、画像のための外部の origin は CSP に要らない。画像が読めないときは、名前の頭文字を出す。ヘッダーのアイコンも同じ画像である（`GET /api/session` が `avatarUrl` を返す）。メールアドレスと、その hash は、設定のほかのどのページにも出さない(`src/site/no-email-leak.test.ts`)。


## viewer

viewer は `src/share/pages.ts` のサービス自身の markup と `/share.js` だけを実行する。ヘッダーとフッターは、ほかの画面と同じ共通の枠である。markup は、作者(フォローの「+」、「共有」「⋯」)、スライド、ページの行、「付箋」、題名、貼った付箋、イベント、説明、関連リンク、記事、引用、同じ集まりのほかの発表の順で、読み上げと Tab の順もこのとおりである。SNS の投稿のタイムラインは置かない。

- iframe は `sandbox="allow-scripts allow-same-origin"`、`referrerpolicy="no-referrer"`、`allow="fullscreen"`。top navigation・popup・download・form を許さない。作者の JS はその deployment の origin で動き、管理 origin の cookie や DOM には届かない。
- CSP は `default-src 'none'; frame-src <deployment の origin> 'self'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self' https://*.<配信ドメイン>; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`。見た目はサービスの共通 CSS だけで決め、style 属性と style 要素は許さない([CSS をビルドして配信する](frontend-css.md)の「境界」)。viewer のスクリプトは、ヘッダーのためにログインの状態を読み、作者の「+」でフォロー・解除するときに同じ origin に POST する。画像は、サービス自身のもの、作者と読者のプロフィール画像(サービスが配る `/avatars/…`)、引用の一覧の表紙である。表紙はスライドが自分のファイルを指すことがあり、ミュートの後は一覧が入れ替わるので、`img-src` はトップページと同じく、すべての版の origin を許す。引用のスライドは枠で動かさないので、`frame-src` は読んでいるスライドの版の origin だけである。viewer 自体は他のサイトに埋め込ませない。
- 「共有」と「⋯」は、左の丸の上の、作者の名前の下のしるしで(広い画面でないときは、作者の行の右端)、「付箋」は、画面の右下に浮く丸いボタンである(F48-AC150。`position: fixed`。スライドが窓の外へ出たら、`src/share/note-button-client.ts` が印を付け、CSS が隠す。スライドが窓の下の端まで来る低い窓では、浮かせると重なるので、ページの行の下に置く。`FULL_OF_SLIDES`)。「全画面」は、ページの行の右端のアイコンである(読み上げの名前は `aria-label`。スマホの幅(760px 以下)では「全画面」の代わりに「縦読み」を置く。[縦読みの実現方式](f49-vertical-reading.md) と、[スマホで、スライドを縦に並べて読む](../features/f49-vertical-reading.md))。「共有」を開くと、共有メニューが出る([共有メニュー](#共有メニュー))。「⋯」を開くと「通報する」と「この作者をミュート」がある。メニューは `<details data-menu>` で、開いているかどうかを `aria-expanded` で示し、外側のクリックと Escape で閉じる。スライドの中を押したときは、別 origin の iframe なのでクリックが viewer に届かない。window の `blur` で、フォーカスが iframe に移っていたら閉じる。1 つを開くと、ほかは閉じる。deployment の origin を直接開く導線は置かない(出回る URL を共有 URL だけにするため)。
- 「全画面」は `ViewerFullscreen` が扱う。iframe に `requestFullscreen` が使えれば Fullscreen API を呼ぶ。使えない iPhone の Safari では、iframe に `data-pseudo-fullscreen` を付けて `position: fixed` で画面いっぱいに広げ、`[data-viewer-fullscreen-exit]` の「全画面を閉じる」(と Escape)で戻す(F03-AC217)。iframe の中の操作は別 origin で受けられないので、閉じる操作は viewer 側に置く。
- 「縦読み」は `ViewerReading` が扱う。画面の状態(ビューアー、縦読み、全画面)は `src/share/reading-screen.ts` の判別可能な union と遷移の関数で、履歴との対応は `src/share/reading-history.ts`、枠の数と倍率は `src/share/reading-geometry.ts` と `reading-pages-client.ts`。縦読みを開くと、同じ URL のまま履歴を 1 つ積み、「<」か端末の「戻る」でビューアーに戻る。ページごとに、版の URL に `#<ページ>` を付けた iframe(`iframe#deck` と同じ `sandbox`、`allow`、`referrerpolicy`)を 1280×720 で開き、箱の幅に縮めて 1 列に積む。viewer が枠に `slide:reading` を `mode`(`off`、`vertical`、`fullscreen`)で送ると、枠の中の script は、`vertical` と `fullscreen` の間、左右 1/3 のタップとスワイプでページを送る補正(F03-AC202〜F03-AC208)を止める。縦読みの枠(`.reading-frame`)は、`pointer-events: none` で、タッチを受けず、親の縦読みの領域へ渡す(reveal.js などは、スライドの上から始まるスワイプを自分で処理して、スクロールが親に渡らないため)。縦読みでは、スライドの中のリンクやボタンは押せない(仮置き D)。スクロール中のページ番号(`.reading-page-number`)は、`src/share/reading-scroll.ts`(いまのページの求め方と、1.2 秒で消す判断。タイマーは引数)と `reading-scroll-client.ts`(スクロールの購読)が出す。総ページ数は、スライドが `slide:page` で伝えるか、viewer が知っていればそれで数える。どちらもなければ、最初の枠の報告のあとに、`iframe.reading-probe`(`.reading-screen` の中、`visibility: hidden`)を 1 枚だけ `#9999` で開き、その枠が伝えるページ(範囲の外を頼むと、ページ番号が最後のページで頭打ちになるスライドの、最後のページ)から数える(`probedTotal`、`reading-geometry.ts`)。この数え方のときは、ページ番号を「3」の形のままにする(F49-AC40)。Slidev は、画面の操作の列の「N / M」の M(開いた直後から出る)と、描画された `.slidev-page[data-slidev-no]` の最大の番号(最初は現在・前・次の 3 ページだけで、全ページは 3 秒後。`preload: false` のページは現在のページになるまで描画されない)の大きいほうを総ページ数として、枠の中の script が、縦読みの枠(`slide:reading` の `mode` が `vertical`)にだけ伝える(`slidevTotal`、`src/pages/reading.ts`。viewer 本体のページ送り(F03)は変えない)。頭打ちの合図も、総ページ数もないスライド(ツールの印のない手書きの HTML で、viewer が総ページ数を知らないものなど)は、画面の外で、枠を 1 ページずつめくって数え、同じ数の枠を並べる(F49-AC49。`reading-flip.ts`、`reading-flip-client.ts`、`reading-verify-client.ts`。限界は [縦読みの実現方式](f49-vertical-reading.md) に書いた)。縦読みのヘッダーの右の「全画面」を押すと、全画面になる。全画面は、`.stage` の `iframe#deck` を、`html.reading-fullscreen` の間だけ `position: fixed` で窓いっぱいに広げる作りで(再読み込みしない)、その上に、右上の 44px の丸いボタン(「⋯」。`.fullscreen-menu-button`)だけを重ねる。ヘッダーは出さない(F49-AC52)。重ねる `.fullscreen-screen` は、タッチを受けず(`pointer-events: none`)、「⋯」、メニュー、ページングのボタンだけが受ける。「⋯」を押すと、メニュー(`.fullscreen-menu`、`role="menu"`)が開き、「ビューアーに戻る」「縦読み表示に切り替える」「ページングを表示する・隠す」を選べる(F49-AC53〜F49-AC55)。メニューが開いている間は、透明な覆い(`.fullscreen-backdrop`)が画面全体を受け止め、スライドへタップが届かない。ページングは、左下の「前のページ」「次のページ」(`.fullscreen-turns`)で、全画面に入るたびに隠れた状態から始まり、押すと、`slide:turn` で枠へページを送る。状態は、`src/share/reading-screen.ts` の `fullscreen`(`menu`、`paging`)が持つ。スライドのタップは、viewer に伝えない(枠の script は、以前は `slide:tap` を送っていたが、取り除いた)。縦読みと全画面の間の移動は、`history.replaceState` で行い、履歴を増やさない(「<」や端末の「戻る」は、どちらからでも、ビューアーに戻る)。作者だけが開ける版(`view.preview`)でも、縦読みを出す(F49-AC41〜F49-AC43。設計は [縦読みの実現方式](f49-vertical-reading.md) の論点 3)。
- 並び(F03-AC229〜F03-AC239、F03-AC268〜F03-AC274、F03-AC281〜F03-AC288)。枠は `slidePageFrame`(`src/share/slide-page-frame.tsx`)、CSS は `src/share/slide-page-style.ts` にある。置いたスライドのページ(`viewerPage`、`src/share/pages.tsx`)と、ほかのサイトのスライドのページ(`src/communities/external-document-page.tsx`)の両方が使う。script は使わない(`/share.js` にレイアウトの処理はない)。
  - **2 つの丸。** `.slide-page` の grid の真ん中の列にスライドを置き、同じマスの後ろに、スライドの左上と右下の角を中心にした丸を敷く。半径は、スライドの高さである。広い画面のスライドの幅は、左右に 140px 以上を空け、ページの行までが窓の高さに入る大きさの、小さいほうにする。丸は押せない(`pointer-events: none`)ので、下のものを押すのを妨げない。
  - **丸の上の文字の色。** 組ごとに、黒か白のうち、丸の色とのコントラスト比が 4.5 以上のものを使う(`src/site/design-tokens.ts`、値の表は `DESIGN.md`。`src/site/slide-pairs.test.ts` が確かめる)。色は `<body data-colours>` で決まる。
  - **丸のわきの文章。** 題名から記事までは、右下の丸をよけて折り返す。丸の輪郭に沿わせた `shape-outside` は、`overflow` などで独立した箱(BFC)に効かないので、12 段に分けた `float` を積んで、丸の形の余白を作る(`CURVE_STEPS`)。
  - **付箋の場所。** 付箋のある読者のページでは、スライドが小さくなって左へ寄り、右の丸の上に付箋が並ぶ([付箋を、スライドの右に並べる実装設計](f48-sticky-notes.md))。
  - **広い画面でないとき。** 作者と「共有」「⋯」をスライドの上の 1 行に置き、文章は丸をよける。「広い画面」の意味は [DESIGN.md](../../DESIGN.md#並べ方) にあり、CSS では `NARROW` の条件である。
  - **題名の下は、送り始めると現れる(F03-AC285)。** `<head>` の最初で、ページを待たせる `src/share/slides-first-client.ts` が、`<html>` に `data-slides-first` を付け、CSS が、広い画面でないときに、題名より下を `opacity: 0` にする。送り始める、Tab で移る、「付箋」が選ばれる(`showNotes`)、のどれかで印を外し、もう付けない。見えないあいだの押し間違いは、`pointer-events: none` で防ぐ。読み上げの操作は、当たりを見ずに部品へ届くので、使える。中身が少なくて送れないページができないよう、`body` の高さを `100lvh` より 16px 長くする。URL の末尾が `#notes` のときは付けない。それを消す `opened-slide-client.ts` より前に置く。`animation-timeline: scroll()` に結べば script は要らないが、使わない。WebKit 27.2 では、ページが短くなって送れなくなると、途中の値のまま止まり、薄いか見えないまま残ることがある(高さと窓を 60 回変えて 14 回)。
  - **始まりの動き(F03-AC286〜F03-AC288)。** `slides-first-client.ts` と一緒に読み込まれる `src/share/slide-opening-client.ts` が、`<html>` の `data-opening` を、`blank`(白いスライドと、作者と題名)→ `lit`(丸が縮んで戻り、スライドが点く)→ `whole`(残りが出る)と進めて、外す。スライドが遅ければ、`blank` → `named`(残りが先に出る)→ `whole` になる。見え方は `src/share/slide-opening-style.ts`、時間は `src/share/slide-opening.ts` にある。スライドが描かれたことは、`slide:shown` の知らせで知る。枠の `load` は、描く前に来ることがあるので、0.1 秒たっても何も知らせない枠(ほかのサービスのものや、大きすぎてスクリプトを入れられないもの)でだけ使う。作者だけが見られるスライドの枠は、空のページから始まるので、その `load` は数えない。翻訳を待つ間は、枠が透けている(`data-translation-hold`)ので、それが外れてから点ける。このときの枠の `opacity` は、0 ではなく 0.001 にする。枠は透かさず、上に白い覆い(`.stage::after`)を置く。Chromium は、`opacity` が 0 の枠の中の最初の描画を知らせず、あとで見えるようにしても、知らせないままになるためである(2026-12-30 に確かめた)。途中で終えるのは、キーを打ったとき、または、押した指やマウスを離して 50 ミリ秒後である。指で押したときの行き先は、離したあとに決まるので、離す前に終えると、同時に現れたボタンが押される。指を置いている間に、順番が来て現れたボタンは、ふつうのボタンと同じく押せる。キーは、はじめからスライドが受け取っているので、スライドの中のスクリプト(`src/pages/script.ts`)が、最初の 1 回だけ `slide:key` で知らせる。何のキーかは送らない。
  - **枠の下の縁の 1px。** `.slide-page > .stage::before` は、スライドの枠の下の縁に、見えない線を 1px 重ねる。Chromium は、直前に描いた絵で枠の上に何も重なっていないと、押した合図を、別 origin の枠へ直に送る。そのため、開いたばかりのメニューや、スクロールの直後の行を押したつもりが、スライドに届くことがあった。何かが重なっていれば、ページに確かめに来る。左の丸の上のメニューは、スライドに重なって開くので、この線より手前に置く(`.viewer-author` の `z-index`)。線が手前だと、線の上に来た項目だけが押せない。
- 作者だけが開ける版(公開する前、停止中、まだ公開していない新しい版)の viewer は、枠に `src` を付けず、`name` と `data-origin` を付ける。同じページの `form[data-owner-launch]` が、60 秒一度きりの token を、版の origin の `/_preview/launch` へ枠を target に送る(`OwnerPreview` が一度だけ送る。CSP の `form-action` は版の origin と管理 origin を許す。`rel="noreferrer"`)。応答は `private, no-store` と `noindex`。「共有」と「⋯」は出さない。仕組みは [viewer で見せる設計](f02-publication.md#viewer-で見せる設計)。
- 作者の JS から viewer へ要求を送る経路はない。viewer が受け取る `postMessage` は、サービス自身の origin が本体の iframe の中から送る「この共有 URL を開く」依頼と、スライドが表示中のページを伝える message だけで、共有 URL の path でなければ無視する。

作者のスライドの編集（`/my/slides/:deck`）は、共有 URL とコピーの操作を出さない(公開したあと、viewer の「共有」から写す)。公開する前だけ、URL の末尾を変える行を出す([URL の名前を変える](f22-browser-drop.md#url-の名前を変える))。埋め込みコードの枠は置かない。コードは viewer の「共有」からだけ取る([埋め込みコード](f25-embed.md#埋め込みコード))。

### 共有メニュー

共有メニューは `components/ViewerShareMenu.tsx` が描画する。コピーの結果・期限は `src/share/viewer-copy-client.ts` が扱い、古い要求や移動前の結果は反映しない。表示ページ番号が変わると、版の iframe からの通知を受けた viewer がページ URL と外部投稿先を更新する。項目は上から次のとおり。

| 項目 | 動き |
| --- | --- |
| URL をコピー | スライド全体の共有 URL(ページ番号なし)を clipboard に書く。URL は読み取り専用の欄(`#share-url`)に見えている |
| いま見ているページの URL をコピー | 表示中のページの URL(`#share-page-url`)を書く。スライドがページを伝えるまで `hidden` で、ページを伝える script のないスライドでは出ないままになる |
| X に投稿、Bluesky に投稿 | それぞれの投稿画面を新しいタブで開くリンク(`target="_blank"`、`rel="noopener noreferrer"`)。X には題名(`text`)と URL(`url`)を、Bluesky には「題名 URL」を 1 つの `text` で渡す。URL は、ページが分かるまでスライド全体の共有 URL で、分かったら表示中のページの URL に変わる |
| 埋め込みコードをコピー | [埋め込みコード](f25-embed.md#埋め込みコード)(`#embed-code`。ページ番号なし)を書く。アップロードした一般公開中のスライドに出す。作者が登録した外部資料では、コピーと投稿に正規の共有 URL を使い、埋め込みコードは出さない |
| ほかのアプリで共有 | `navigator.share` に題名と表示中のページの URL を渡す。`navigator.share` がないブラウザでは `hidden` のままにする |

- 投稿のリンクは、ふつうのリンクである。viewer の CSP はリンクの移動先を制限しないので、CSP を広げていない。投稿先のサービスへ request が出るのは、読者がリンクを押したときだけである。viewer のページは `Referrer-Policy: no-referrer` なので、投稿先に viewer の URL は Referer としては伝わらない(渡すのは、リンクに入れた題名と URL だけ)。
- リンクの宛先は、サーバーが題名までを組み立てて `data-share-post` に置き(`src/share/share-links.ts`)、`/share.js` がその後ろに `encodeURIComponent` した URL を付ける。空白は `%20` で綴る(`+` を空白として読まない受け手があるため)。
- コピーできたことは、押したボタンの文字を 2 秒間「コピーしました」に変えて示す。同じ文字を、メニューの中の `role="status"` の行(`#share-status`。画面には出さない)にも書き、読み上げに伝える。行は 2 秒後に空に戻すので、続けてコピーしても読み上げられる。
- clipboard が使えない、または断られたときは、その URL の欄を選択した状態にして、手でコピーできるようにする。ふだん隠している欄(表示中のページの URL、埋め込みコード)は、このときに出す。コピーできたとは示さない。
- 開閉は、ほかのメニューと同じ `<details data-menu>` の仕組みを使う。キーボードでは、Enter で開き、Tab で項目を進み、Escape で閉じてボタンにフォーカスが戻る。

### 画面の枠

viewer、スライドの編集、スライドの管理、設定、トップは、枠ごとに別の関数に分けてある。枠の中身を変える機能は、その枠のファイルだけを変える。

| 画面 | 枠 | 関数とファイル |
| --- | --- | --- |
| viewer | viewer(と埋め込み)の行き来は、ページ全体の移動にする(F03-AC72)。viewer は作者のスライドの枠を持ち、`form-action 'none'` と、1 つの deck の origin だけの `frame-src` という、ほかの画面と違う CSP の下で動く。作者だけが開ける版の viewer(token と launch の form)も同じ読み込みで動くので、router のための経路(特別な header、script からの token の発行)は作らない。`/share.js` の登録は、viewer を全体で読み込んだときに 1 度だけ動く |
| viewer | 作者と、フォローの「+」 | `viewerAuthor`(`src/share/viewer-author.tsx`)、`ViewerFollow`(`components/ViewerFollow.tsx`) |
| viewer | 左の丸の上のしるし(共有、⋯) | `viewerActions`(`src/share/viewer-actions.tsx`) |
| viewer | 「付箋」のボタン | `viewerNote`(`src/share/viewer-actions.tsx`) |
| viewer | 貼った付箋 | `viewerNotes`(`src/share/viewer-actions.tsx`)。[付箋を、スライドの右に並べる実装設計](f48-sticky-notes.md) |
| viewer | ページの行の右端(全画面、縦読み) | `viewerScreens`(`src/share/viewer-actions.tsx`) |
| viewer | 引用 | `viewerCitations`(`src/share/viewer-citations.tsx`) |
| viewer | スタイル | `viewerStyle`(`src/share/viewer-style.ts`) |
| スライドの編集 | 全体の並び(左に「読む人に見えるところ」、右に項目を 1 行ずつ。F03-AC256〜F03-AC259)と、外部のスライドの最初の行 | `deckPageBody`(`src/decks/deck-page.tsx`)。行の形は `editItem`(押すと開く)と `editRow`(ボタンがある)の 2 つ(`src/decks/edit-item.tsx`)。見た目は `src/decks/deck-edit.css` |
| スライドの編集 | 読む人に見えるところ | `SlidePreview`(`components/SlidePreview.tsx`)。入力欄が持つ値を読んで、書いている間も追う(`src/decks/fields-client.ts`) |
| スライドの編集 | 公開、新しい版 | `versionRowsOf`(`src/decks/slide-frame.tsx`)。版は純粋な `versionRows`(`src/publication/version-rows.ts`)が決め、お知らせは `publicationNotices`(`src/publication/panel.tsx`)が出す |
| スライドの編集 | 題名、説明 | `metadataItem`(`src/decks/metadata-frame.tsx`)。行に出る値と、開く・やめるの動きは `DeckTextValue`(`components/DeckTextValue.tsx`) |
| スライドの編集 | URL の名前(公開する前だけ) | `shareUrlFrame`(`src/decks/share-url-frame.tsx`) |
| スライドの編集 | 削除 | `deletionFrame`(`src/decks/deletion-frame.tsx`) |
| スライドの管理 | 一覧とドロップ枠 | `deckListBody`・`deckListDropFrame`(`src/decks/deck-list-page.ts`) |
| 設定 | 項目の一覧と、選んだ項目の枠 | `settingsBody`(`src/site/settings-pages.tsx`)。項目の中身は、`src/routes/settings/` の各ページが渡す |
| 設定 | AI エージェント | `settingsAgentFrame`(`src/site/settings-agent-frame.tsx`) |
| プロフィール | 全体の並びと、スライドの格子 | `profileBody`(`src/share/profile-page.tsx`) |
| プロフィール | 切り替え「スライド / コミュニティ / フォロー中 / フォロワー / 引用した / 引用された」 | `profileTabs`(`src/profile/profile-tabs.tsx`) |
| プロフィール | フォロー中とフォロワーの一覧 | `peopleListBody`(`src/follows/people-pages.tsx`) |
| アップロード | 全体(題、ドロップ枠、URL の欄) | `uploadPage`(`src/drops/upload-page.tsx`) |
| トップ | ファイルを重ねたときの枠 | `HomeDrop`(`components/HomeDrop.tsx`) |
| トップ | 集まりのポスター(F44。[トップを、集まりのポスターから始める](../features/f44-home-timeline.md)) | `Poster`(`components/Poster.tsx`)。状態のない、サーバーの部品。どの集まりを、どの順に出すかは `listPosters`(`src/site/home-gatherings-store.ts`)。スライドと並びは、集まりのページと同じ決まり(`gatheredSlides`)で読む。見出しの大きさは、サーバーが字の幅から計算した em の幅(`nameWidth`)と、CSS だけで決まる(`src/site/poster-style.ts`)。続きは `MorePosters`(`components/MorePosters.tsx`)が `/api/home/posters` から、描いた HTML で受け取って足す |
| トップ | 「あたらしいスライド」 | `HomeSlides`(`components/HomeSlides.tsx`)。ポスターに出ているスライドを除いて、サーバーが最初の 5 枚を渡す(`listNewSlides`、`src/site/home-slides-store.ts`)。何枚見せるかは、画面の幅で CSS が決める(`src/site/home-style.ts`)。続きは `/api/public/slides` の JSON で受け取り、ページのどのポスターにも、一覧にもないものだけを足す(`receiveSlides`、`src/site/home-slides.ts`) |
| トップ | 「あたらしい顔ぶれ」「コミュニティ」 | `HomePeople`、`HomeCommunities`(サーバーの部品)。その場でフォローする「+」だけが `FollowPlus`(`components/FollowPlus.tsx`)で、ログインしていない人には、ログインを促すリンクになる(`FollowOffer`) |

スライドの編集の行は `<details name>` で、ブラウザーが 1 つだけ開いておく。どの行を開いて出すかは、URL の `item`(`src/decks/edit-items.ts`)で決まる。フォームのあとの行き先と、AI エージェントに返す URL は、`itemPath` で作る。

viewer の共有 URL と埋め込みコードのコピーは `ViewerShareMenu`(`components/ViewerShareMenu.tsx`)、設定の MCP URL のコピーは `CopyField`(`components/CopyField.tsx`) が扱う。アップロード、スライドの管理、差し替えのドロップ枠は `DropZone`(`components/DropZone.tsx`) を共有する。表紙のカードは `DeckCard`(`components/DeckCard.tsx`)、日付の書式は `dayFormats`(`src/share/dates.ts`)、メニューは `<details data-menu>`(`public/share.js` が 1 か所で開閉を扱う)である。

スライドの管理の一覧と、スライドの編集の題名・表紙は、作者のスライドを `listOwnDecks`(`src/decks/own-decks-store.ts`)で読む。

### 画面の移り方

画面を移るとき、ヘッダーとフッターを残して、本文だけを差し替える。[URL を渡して読んでもらう](../features/f03-sharing.md)の F03-AC50〜F03-AC64、F03-AC67〜F03-AC69、F03-AC233 の設計で、実装済みである(2026-11-20)。

| 決めたこと | 内容 |
| --- | --- |
| 仕組み | `@barefootjs/router` の `startRouter()` を、入口 `src/site/router-client.ts` で 1 度だけ呼ぶ。同じ origin のリンクを横取りし、ふつうのページの HTML を取りに行き、差し替えの場所 `[bf-region]` の中身だけを入れ替える。JavaScript が動かないときは、リンクのままふつうに移る |
| 版 | `@barefootjs/*` はすべて `^0.41.3` にそろえた(`pnpm-lock.yaml` も同じ)。npm の最新は `0.41.3`(2026-11-20 に確認)。`0.40.2` からの変更は、GitHub の release で `client` `jsx` `hono` を読み、コンパイラの修正(子コンポーネントへの spread、Fragment の分岐の属性、配列の子、prop の既定値は `undefined` のときだけ使う)で、このリポジトリのコンポーネントの出力は変わらない。`router` は `0.41.0` からの変更なし。`pnpm build` とコンポーネントのテストが通ることで確かめた |
| 差し替えの場所 | 共通の枠(`src/site/service-page.tsx` の `servicePage`、トップの言語別シェルは `home-page.tsx`)の `<main bf-region="page">` と、ヘッダーの言語の切り替え(`components/LanguageMenu.tsx` の `bf-region="language"` と、アカウントのメニューの中の `components/LanguageRow.tsx` の `bf-region="language-row"`)。ほかのヘッダーとフッターは外にある。`<main>` の属性は差し替えで変わらないので、ページごとの幅(`page-wide` `page-reading` `page-narrow`)と固有の class は、中身の先頭の `<div class="page …">` に付ける。`main.page-reading` などの CSS は `.page-reading` などに直した。「アップロードの状態」の画面(`/uploads/:id`)も同じ枠にした |
| ページごとの CSS | 最初の文書の `<head>` で `dist/service-css.json` が指す共通 CSS を読む。通常の本文には CSS を埋め込まない。router は遷移先の `X-Service-Stylesheet` が現在のハッシュと異なる場合に文書全体を読み直す。 |
| ページごとの script | `/share.js`(ヘッダー、共有メニュー、コピーなど)は全ページが 1 度だけ読む。ページの要素に付ける処理は `bindX(root)` の関数にし、`window.slidePage.onMount(bind)` で登録する。全体を読み込んだときは `document` に、移った後は router が差し替えた `<main>` に 1 度ずつ呼ぶ。要素ごとに `WeakSet` で 1 度しか付けないので、二重にならない。`document` と `window` に付ける listener(メニュー、`message`)は 1 度だけ付け、動くときに探す(viewer の iframe は `message` を受け取った時点で探す)。ドロップ枠は BarefootJS が差し替え先で起動する。 |
| router の入口 | `vite.config.ts` が、コンポーネントと一緒に `router-client.ts` を `/components/assets/router.js`(名前が変わらない)として組む。`servicePage` が `/share.js` の後に `type="module"` で読む。BarefootJS の client runtime は、移った先にコンポーネント(`bf-s`)があるときだけ、動的に読む(トップ) |
| 差し替えない移動 | `src/site/router-policy.ts` の `movesInFrame`(純粋)で決める。`data-bf-router="false"`、`download`、`target`(`_self` 以外)、`rel=external`、別の origin(作者のスライドの origin を含む)、同じページの `#hash`、`?lang=`(言語の切り替え)、viewer(`/@handle/slug` と `/view/`)、`/auth/`(ログイン・ログアウト)、`/account/`(退会)、`/api/`、`/oauth/`、`/mcp`、`/oembed`、`/embed/`、`/uploads/`、`/upload`(ヘッダーに「アップロード」がなく、ほかの画面と違う)(これらのページからのリンクも、全体の移動)。フォームの送信と `fetch` は router が横取りしないので、いまのまま(ログアウトは `/share.js` が `fetch` して読み直す。ファイルの送信はドロップ枠 が `fetch` し、終わったら `location.assign`)。区画のない画面(埋め込み、`/uploads/:id` の中身など)へ向かうリンクは、router が取りに行った後に、ページ全体の移動に戻る(router の決まり) |
| 同じページの戻る・進む | router は、戻る・進むで着いた履歴の URL が、自分が最後に出したページの URL と違うと、そのページを読み直す。ところが viewer は、ページを送るたびに `history.replaceState` で URL を書き換え(`/@owner/slug/2`)、縦読みは同じページの上に履歴を 1 つ積む。そのため、ページを送ってから縦読みを閉じると、router が viewer を読み直していた。記事のプレビュー(POST で描いた画面)では、公開用の viewer に移り、「編集に戻る」が消えていた(#1321)。そこで、`router-client.ts` が、いま出しているページの印(`slidePage`)を履歴の state に付け(最初の読み込みと、router が移った後)、縦読みが積む履歴も、いまの state を引き継ぐ。履歴は文書より長く残り、ほかのページから戻ると、文書だけが読み直される。そこで、印には文書ごとの目印を入れ、前の文書が付けた印と重ならないようにする(重なると、アドレスだけが変わり、画面が替わらない)。読み直したページは、履歴に残っている自分の印をそのまま使う(縦読みが積んだ履歴とのつながりを保つため)。戻る・進むで着いた履歴に、いまのページの印があれば、router の listener より先に呼ばれる listener が、router を止めて、いまの URL で始め直す。router はその popstate を受けず、ページを読み直さない。縦読みなど、ほかの listener は popstate を受ける。判断は `router-policy.ts` の `entryOfPage`(純粋) |
| 履歴に書く時 | 本文を差し替えるのと同じ処理の中で書く。間に何も待たない。router は、新しいページの部品のファイルが届くまで書くのを待つ作りで、その間に「戻る」を押すと 2 つ前のページに戻り、続けて別のリンクを押すと、いま見たページが履歴に残らなかった。待ちが数ミリ秒でも、その間の「戻る」を router が聞き落とし、アドレスと画面が食い違った。そこで、`router-client.ts` の `loadModule` は、読み込みを始めるだけで待たず、`rehydrate` が、そのページの使うファイルを待ってから部品を動かす。届かなかったファイルは、次に使うページで取り直す。ヘッダーは差し替えないので、開いているメニューは、本文を差し替えるときに閉じる |
| スクロールの位置 | リンクで移ると、上から出る。戻る・進むと、離れたときの位置に出る。位置は、ページの印(`slidePage`)ごとに、タブの `sessionStorage`(`slide:places`、50 件まで)に残す。文書を読み直しても使える。router が動かしたページの履歴は、`scrollRestoration` を `manual` にする。`auto` のままだと、ブラウザーが戻るとすぐに、まだ前のページが出ている画面を動かしてしまう。替わったページは、描かれる前に、その位置へ動かす(`src/site/page-entries-client.ts`)。文書ごと離れるページの履歴だけは、離れるとき(`pagehide`)に `auto` へ戻す。全体を読み直すときは、ブラウザーのほうがうまく戻すため |
| 移った後 | 題と `description` などは router が新しいページのものにする。フォーカスは本文の最初の見出し(なければ `<main>`)に移り、題を読み上げる。ヘッダーの言語の切り替えのリンクは、別の差し替えの場所(`bf-region="language"` と `bf-region="language-row"`)として、本文と一緒に新しいページのものになる。viewer でページを送ったときは、いま見ているページを指すように書き換える |
| viewer | 差し替えで、作者のスライドの枠が作り直される。`/share.js` の処理は、枠ごとに 1 度だけ付ける。`message` は、受け取った時点で `iframe#deck[data-share]` を探すので、viewer を何度移っても listener は 1 つ。作者限定の枠では `OwnerPreview` が表示中のフォームを一度だけ POST する。旧文書の `form[data-launch]` は旧来の `/share.js` で開く。作者限定の viewer は `Sec-Fetch-Dest: document` の読み込みにだけ、一度きりの token を作るので、router の取りに行く request に `X-Slide-Move: 1` を付け、同じ origin(`Sec-Fetch-Site: same-origin`)のときだけ、文書の読み込みとして答える。別のサイトは custom header を送れない |
| トップ | 中身は、ページを読み込んでも、差し替えで移っても、受け取った HTML に載っている(F44-AC48)。CLS は、ブラウザで測る(`src/site/home-page.browser.test.ts`、`router.browser.test.ts`) |
| CSP | **広げない**(F03-AC63)。文書の CSP は、移った後の本文にも当たる。そこで、CSP を足して違いをなくすのではなく、違うページ(viewer と埋め込み。`isWholePagePath`)との行き来を、ページ全体の移動にした(F03-AC72)。ほかのページの間も、`router-client.ts` が、router の取りに行く request を包み、移る前のページの CSP(最初は `HEAD` で 1 度だけ読み、あとは移ったページのもの)が、移る先の CSP の `script-src`・`connect-src`・`style-src`・`img-src`・`frame-src` を許し、移る先の本文にフォームがあるときは `form-action` も許すかを `policyCovers` で調べる。許さなければ 409 を返し、router が全体の移動に戻る(F03-AC73)。戻る・進むのときは、移る前のページのものでなく、文書を読み込んだときの CSP で調べる(実際に効いているのはこれなので、同じ文書の中で出したページには、いつも差し替えで戻れる)。許さなければ、いまの履歴のまま読み直す。たとえば、ヘルプ(`form-action 'none'`)から設定へは全体の移動で、設定からヘルプへはページの中で移る。トップは、自分専用の CSP(`topPagePolicy`、`src/decks/pages.ts`)で、どのサイトの画像も許している(F44-AC57、F44-AC58)ので、これを許さないページからトップへは全体の移動になり、外部の表紙が並ぶ集まりやコミュニティのページからと、トップからほかのページへは、差し替えで移れる。許可の画面(`/oauth/`)などの全体のページからのリンクも、全体の移動にする。作者のファイルの CSP と iframe の `sandbox`、別の origin は変えない |
| cache と認証 | router は `Accept: text/html`、`credentials: same-origin` で取りに行き、ページが答えを変える(ログイン状態、作者向けの要素)のを壊さないよう、先読み(`prefetch`)を切り、router の cache の期限を 0 にした(毎回取りに行く)。ページの `Cache-Control`(`no-store`、トップは `no-cache`)と `Vary: Cookie` は、ふつうの読み込みと同じに効く。ログイン中は、`cache: 'no-store'` で取りに行き、トップと集まりのページの答えには `no-cache` と書かれる(Chrome に、離れたときの一覧を覚えさせるため。[新しい見た目の動き](redesign.md))。ヘッダーの口(`data-account`)は空で出て `/api/session` で描くので、どの訪問者にも同じ HTML である。ヘッダーは差し替えないので、移るたびに `/api/session` を取り直すこともしない。トップは、「もっと見る」を押したときだけ、続きを取りに行く |
| 確かめ方 | `src/site/router.browser.test.ts`(Playwright)で、文書とヘッダーの要素が同じであること、題・`og:`・フォーカス、戻る・進む、全体の移動になる移動、viewer の共有メニュー・コピー・URL の更新が 1 回ずつ(2 回移った後も)、CLS、移った後の計算後のスタイル、ドロップ枠を確かめる。`src/site/router-policy.pure.test.ts` と `router-policy-routes.test.ts` で、リンクの判断と CSP を確かめる。viewer の隔離(`src/share/viewer.browser.test.ts`)、`src/preview/cross-deck.browser.test.ts`、トップ、狭い幅、`account-link.browser.test.ts` の既存のテストは通る |

## 読者向けの配信と内部 cache

版の origin への匿名の request は、F02 の [配信の認可と失効](f02-publication.md#配信の認可と失効) と同じく毎回 D1 で認可する。認可を通った一般公開の file だけが、Workers Cache を有効にした名前付き entrypoint `ContentFiles`（`src/app/worker-routes.ts`）を `ctx.exports` 経由で呼び、保存済みの bytes を読む。

| 項目 | 内容 |
| --- | --- |
| 内部 URL と cache key | `https://content-files.internal/<revision>/<deployment ID>/<sha256>/<object key>`（各部分は URL エンコード）。Workers Cache の key は path で、request の host を含まない。deployment と file の digest を path に入れるので、別の deck や版の同じ `/index.html` は別の entry になる |
| revision | `src/preview/stored-file.ts` の `CONTENT_CACHE_REVISION`。同じ file でも返す bytes を変えるときに上げる |
| 内部の応答 | `Cache-Control: public, max-age=31536000, immutable`、`Cache-Tag: deployment-<ID>`。見つからない object は `no-store` の 404 で cache しない |
| 読者への応答 | gateway が header を付け直す。`Cache-Control: no-cache, no-transform`、weak の `ETag: W/"<sha256>"`、F02 の CSP。内部の長い TTL は browser に渡さない。`X-Content-Cache` に内部 cache の `Cf-Cache-Status`（`HIT`・`MISS` など）を写す |
| 作者限定の閲覧 | 共有 cache を通さず R2 から直接読み、`private, no-store` を返す |

停止・置き換えの後は、内部 cache が温まっていても gateway の認可で 404 になり、`ContentFiles` は呼ばれない。cache の purge は失効の手段にしない。deck を削除して R2 の object を消した後も、内部 cache の entry は期限まで残りうるが、D1 が拒否するので配信されない。消したいときは `Cache-Tag` で手動に purge する。自動の purge は実装していない。

`cross_version_cache` は entrypoint ごとには指定できないので、top level の `cache` に `enabled: false` と合わせて指定する。cache を有効にした `ContentFiles` だけに効き、Worker の version をまたいで entry を使い回す。返す bytes を変えるときは revision を上げ、古い entry を読まないようにする。デプロイ後に温まった file が `HIT` のままかは本番で確かめる。

`ContentFiles` は route を持たない名前付き entrypoint で、外部の request は届かない。default の entrypoint は cache を無効にし、すべての request を認可する。R2 bucket は公開せず、r2.dev の development URL も使わない。

ETag は weak にする。Cloudflare は圧縮した応答から strong な `ETag` を外すため、F02 の strong な `ETag` では browser の再検証で 304 を返せなかった。`If-None-Match` は weak 比較で照合し、一覧・`*`・strong 表記も受け付ける。ただし、HTML を書き換えうる機能（Email Obfuscation、Automatic HTTPS Rewrites、Replace insecure JavaScript libraries）が有効だと、Cloudflare は weak な `ETag` も外す（[ETag の文書](https://developers.cloudflare.com/cache/reference/etag-headers/)）。2026-11-07 の反映後、当時の試用の配信ドメイン（`kobaken.co`）の版の origin では配信した HTML が保存した bytes と一致したまま `ETag` だけが外れ、304 にならなかった。最初の 2 つを Configuration Rule で Off にしても外れたままで、zone の Replace insecure JavaScript libraries を一時的に Off にすると `ETag` が付き 304 が返った。この機能は zone 全体にしか設定できず、同じ zone のほかのサイトの守りも外れる。そこで作者のファイルの応答に `no-transform` を付け、本文を書き換えないよう edge に伝える。作者の bytes をそのまま届けるという約束にも合う。代わりに Cloudflare は応答を圧縮しない。反映後、最初の 2 つを Off にしていた Configuration Rule も無効にし、3 つとも zone で On のまま `ETag` が残り 304 が返ることを確かめた。そのため配信用 zone に Configuration Rule は置かない（[本番に反映する](deploy.md#初回の設定)）。

`ctx` のない呼び出し（テスト）では R2 を直接読む。ローカルの開発サーバーは `ctx.exports` を通すが cache は再現しないので、`X-Content-Cache` は `none` になる。cache の cold・warm は Workers Cache を模したテスト（`src/preview/content-cache.test.ts`）と、本番の `X-Content-Cache` で確かめる。


## 対応ブラウザと外部依存

最初に対応するのは、デスクトップの Chrome・Edge・Firefox・Safari と、スマートフォンの iOS Safari・Android Chrome の最新版。page adapter のない deck も元の HTML のまま表示し、ページの判定はしない。操作は資料自身の JS に任せる。キーボード操作のため、viewer は読み込み時に iframe へ focus を移す。

iOS Safari は、touch の処理が登録された場所にだけ touch を送る。別の origin の iframe の中では、資料の `window`・`document` に付けた処理をこの判定に数えない。そのため `window` だけでスワイプを受け取る資料は、viewer の中では touch を 1 つも受け取れず、進まなかった（2026-11-07、iOS 18.7 の Safari 26.6.3。資料だけで開くと進み、Android Chrome は viewer の中でも進んだ）。資料の要素に touch の処理が 1 つでもあると、`window` にも届いた。viewer は `/share.js` で iframe 要素に何もしない passive な `touchstart` の処理を登録し、iframe の場所を touch の処理ありとみなさせる。実機で、`window` だけで受け取る資料が viewer の中でもスワイプで進むことを確かめた。

タップは別の仕組みで、viewer では直せない。iOS Safari は、リンク・ボタン・click の処理が付いた要素など、クリックできると判定した要素でしか `click` を出さない。`window` に付けた処理は判定に数えないので、`window` でタップを受け取る資料は、資料だけで開いても iPhone ではタップで進まない。資料の作者は、タップの処理をスライドの要素に付ける（[slide-sample](https://github.com/piconic-ai/slide-sample) の `nav.js` を参照）。

キーボードでしか送れない資料(touch の処理がない資料)には、サービスが差し込む script がスワイプとタップを補う（F03-AC202〜F03-AC208、`src/pages/gesture.ts`・`src/pages/script.ts`）。タップは `click` ではなく `touchstart`・`touchend` から判定する。iOS は `window` に付けた `click` を出さないが、viewer と埋め込みのページが iframe に passive な `touchstart` を登録しているので、資料の `window` には touch が届くためである。次へ・前へは、資料の `document.body` に `ArrowRight`・`ArrowLeft` の `keydown`（`key`・`code`・`keyCode`・`which` を付けたもの）を送る。

- **二重送りの防ぎ方。** 資料が自前の touch 操作を持つかは、解析して決めない。操作の後 80ms（`SETTLE_MS`）待ち、ページ番号が操作の前と同じならキーを送る。変わっていたら、資料が自分で送ったとみなして、その文書では以後送らない。ページ番号は、`tell` と同じ `pageOf()` で読む（fragment、または reveal.js などの adapter）。操作が重なって、待っている間に別の操作が始まったときは、その間にサービス自身がキーを送っていれば、ページの変化を資料自身のものとみなさず、キーを送る(`afterSettling` の `sentSince`)。みなすと、速く連打しただけで補正が止まる。
- **対象。** `tool === null`（reveal.js のような自前の touch を持つ既知のツールでない）で、ページ番号が分かる資料だけである。
- **送らない操作。** リンク・ボタン・入力欄・動画・`cursor: pointer` の要素の上のタップ、縦のスワイプ、指 2 本以上、拡大中、テキスト選択中、横にスクロールできる要素（`overflow-x` が `auto`・`scroll` で、中身が幅を超えるもの）の上で始まったスワイプ。判定の純粋な部分（`gestureOf`、`tappedForItself`、`scrollsAcross`、`afterSettling`、`mayTurn`、`keyOf`）は `GESTURE_SOURCE` にあり、`src/pages/gesture.pure.test.ts` が同じ text を動かして確かめる。
- **埋め込みでも動く。** これまで script は、スライドが viewer の直下にないとき（`parent !== top`）に何もせず終わっていた。いまは、枠の中（`parent !== window`）なら動かし、ページを viewer に伝える部分と、viewer の問い合わせに答える部分だけを、`parent === top` のときに限る。他の site に置いた埋め込みでも、補正が動く。
- **限界。** 遷移のアニメーションが終わってから fragment を書く資料と、touch で送るのにページ番号を外に出さない資料は、二重に進みうる。`isTrusted` を見る資料と、キーを使わない資料には効かないが、何も起きないだけである。作者が補正を止める設定は、まだない（仕様の「作らないこと」）。
- **確認。** `src/pages/gesture.browser.test.ts` は、Chromium（Pixel 7 の模擬）で、DevTools の入力 event を使って、viewer と埋め込みで操作する。WebKit では iOS の touch 配送を再現できないので、実機の iOS Safari と Android Chrome で、デプロイ後に人が確かめる。

作者のファイルの CSP は `sandbox`・`worker-src`・`frame-ancestors` だけを制限し、外部の font・script・画像の読み込みと `fetch` は止めない。理由と、読者への説明は [外部との通信](#外部との通信) に書く。サービスは外部 URL を proxy せず、外部依存の可用性は作者の責任とする。発表で確実に使う資料は、依存を deployment に含めることを勧める。

自動の確認は `src/share/viewer.browser.test.ts` で行う。engine は環境変数 `BROWSER`（`chromium`・`webkit`・`firefox`、既定は `chromium`）で選ぶ。`pnpm test` は Chromium で、CI の `Viewer on webkit`・`Viewer on firefox` が WebKit（Safari の engine）と Firefox で同じテストを動かす。スマートフォンは、WebKit では iPhone 13、Chromium では Pixel 7 の画面サイズ・タッチを模し、Firefox は幅 390px の画面で確かめる。実機の iOS Safari・Android Chrome とは別物である。service worker の登録が CSP で拒否されたときの文言は engine ごとに違うので、engine ごとに照合する。すべての request を Worker の `fetch` に通し、実際の header のもとで確かめる。

- module script、相対パス・root 相対パスの CSS と画像、宣言した directory index（`/next/`）が読み込め、viewer の iframe が focus を持つ。
- スマートフォン幅で横スクロールが出ず、iframe が幅いっぱいに広がり、リンクをコピーできる。
- 作者の JS が top navigation（読み込み時と、読者のクリック後の両方）・popup・form 送信・service worker 登録を試みても通らない。判定は JS の戻り値ではなく、外に出た request、開いたページの数、service worker の登録が CSP で拒否されたことで行う。iframe の `sandbox` と作者ファイルの CSP の `sandbox` はそれぞれ単独でも止めることを、片方だけを外した viewer と、iframe を使わずトップレベルで開いた deck で確かめる。どちらかの層、`worker-src`(作者の Service Worker を許す変更)、または `allow-top-navigation-by-user-activation` などの許可を足す変更でテストが失敗することを確認済み。
- 管理 API への request には owner の cookie が付かず、拒否され、CORS の許可も返らない。Playwright が応答を差し込むときは browser の CORS 検査が働かないため、応答が読めないことではなく request と応答の header で確かめる。

管理 origin の cookie や DOM に作者の JS が触れないことは、版の origin が別の site であることによる。これはブラウザの same-origin policy の結果で、このテストの対象にしていない。外部の font・script・画像を止めないことも、テストでは確かめていない（テストは外への request を遮断する）。

iOS Safari・Android Chrome の実機と、本番の Cloudflare 経由での表示は、デプロイ後に作者が確かめる。

## 表示中のページ

共有 URL の `/@handle/slug/6` は 6 ページ目から開く。viewer がスライドの URL に `#6` を付けて渡す。逆向きに、読者がスライドの中でめくったページを viewer が知るには、スライドの側から伝える必要がある。スライドは別 origin の枠の中で動き、viewer からは中が見えないためである。計画は [スライドが「いま何ページ目か」を slide に伝えられるようにする #138](https://github.com/piconic-ai/slide/issues/138)。

- ページを伝える script(`src/pages/script.ts` の `pageScript`)は、配信 origin が版のトップの `index.html` を配るときに、inline で差し込む(`src/pages/inject.ts`、[差し込み](#差し込み))。作者は何も書かなくてよい。R2 の object は変えず、置き直さなくても、すでにある版にも効く。
- 配信 origin は `GET /_preview/pages.js` でも同じ文字列を返す。作者が `<script src="/_preview/pages.js"></script>` を書いた HTML と、以前はアップロードのときに uploader・ブラウザのドロップ・MCP の受け口がこの 1 行を足していた版のためである(いまは足さない。足した 1 行は、作者の CSP に止められると、コンソールに違反を残していた)。差し込んだ script と外のファイルの script は、先に動いたほうが文書に印(`Symbol.for('slide.page-script')` の window のプロパティ)を付け、もう一方は何もしない。差し込む script は `<head>` の先頭近くにあり、外のファイルより先に動くので、差し込めた版では差し込んだほうが働く。差し込めなかった版では、外のファイルのほうが働く(CSP が許すとき)。script は誰にでも同じ内容を返し、`public, max-age=300` を付ける。`_preview/` は作者のファイルに使わせない path である。
- script は fragment の番号(`#6`)をページ番号として読み(query に `slide` があれば、そちらを先に読む。peitho の viewer は `?slide=6` に書くため。F03-AC174)、変わるたびに `postMessage` で viewer に `{ type: 'slide:page', page, total? }` を送る。`total`(総ページ数)は、確実に数えられるツールだけが付ける。reveal.js は縦のスタックを含めたページの数、Marp は `svg[data-marpit-svg]` の数(読み込み中と、`?slide=` を使う書き方では付けない)、suraido.js は標準の `.pager`(「現在 / 総数」)の総数で、現在が fragment のページと合うときだけ付ける。Slidev と、ほかのスライドは付けない。viewer は `page <= total <= 9999` の整数だけを受け取り、`data-slide-total` に記録する(不正なら不明にする)。fragment がなければ 1 ページ目とする。見出しの名前や別のツールの綴りなど、ページ番号として読めない fragment のときは何も送らない(1 ページ目と決めつけると、読者のアドレスが見ていたページから外れるため)。`#6` は Marp の綴り、`?slide=6` は peitho の綴りである。ツールは History API でも fragment を変え、そのときは event が出ないので、`pushState` と `replaceState` を包んで拾う。送る相手は管理 origin だけで、スライド自身の最上位の文書だけが送る。viewer の script が後から読み込まれると、それより前の知らせは届かないので、viewer は受け取る準備ができたときに `{ type: 'slide:page-request' }` で尋ね、script は表示中のページをもう一度送る。
- 中身を初めて描いたとき、script は `{ type: 'slide:shown' }` を送る(Paint Timing の `first-contentful-paint`。知らせないブラウザーでは、`<body>` に要素が入った次のフレーム)。viewer は、一覧から開いたスライドの表紙を、これで外す(F53-AC4)。
- スライドの中で M が押され、スライドがそれを使わなかったとき、script は `{ type: 'slide:note-key' }` を送る。viewer は、付箋の紙を出す([付箋を、スライドの右に並べる実装設計](f48-sticky-notes.md)。F48-AC152)。ほかのキーは送らない。
- `ViewerDeckFrame` は、本体の枠の、その版の origin からの知らせだけを受け取る。下に小さく並べたほかのスライドの枠からの知らせと、1 から 9999 の整数でない番号は無視する。受け取ると、アドレスバーと、共有メニューの「いま見ているページの URL」と投稿のリンクを `/@handle/slug/6` に合わせる(1 ページ目は番号なし)。読者が共有する URL が、見ていたページを開く。スライド全体の共有 URL(「URL をコピー」)は変えない。
- `ViewerDeckFrame` は表示中の資料の番号を同じ viewer の `data-current-slide` に記録し、共有メニューと確認リンクへ `viewer-page-changed` で知らせる。固定の `/share.js` は、部品の起動より早い通知があれば版の origin・window と番号を照合し、最新の1件を枠に預ける。部品の起動と履歴復帰では現在の枠に番号を問い合わせる。
- ページ番号はスライドの自己申告で、表示の補助にだけ使う。安全の判定には使わない。
- ページを伝えない(query の `slide` や fragment がページ番号の形でない、または差し込めなかった)スライドは、これまでと同じに動く。Marp(`@marp-team/marp-cli` 4.5.1)で作ったスライドでは、矢印キーでめくるたびに番号が届くことを手元で確かめた。Reveal.js のように fragment の形が違うツールの読み替えは、まだ一部である。ツールごとの読み替えは、作ると決めた(2026-11-27。reveal.js から作っている。[ツールごとの読み替え](#ツールごとの読み替え))。

### 差し込み

`src/preview/content-routes.ts` が、版のトップの `index.html`(path が `index.html`、media type が `text/html`)を配るときに、`src/pages/inject.ts` の `injectIntoBytes` を通す。ほかの HTML ファイルには差し込まない。viewer が開くのはトップで、ページ番号はトップの fragment だからである。ほかのページが伝えた番号は、トップのページ番号と取り違えられる。

- 差し込む文字列は `pageScript(viewerOrigin)` だけで、viewer の origin は設定(`PUBLIC_ORIGIN`)から作る。ユーザー由来の値は入らない。
- 文書の読み取りは `src/pages/markup.ts` の `readHead` が行う。以前の `scripts/page-script.mjs` と同じく、コメント、script などの text、`<template>` の中の tag は数えず、閉じない tag は引用符の状態ごとに 1 度だけ末尾まで読む(大きさに比例する時間で終わる)。読むのは `<body>` の開始 tag までで、`<body>` の後の meta の CSP は、ブラウザが無視するので数えない。tag の名前と属性の名前は大文字小文字を区別せず、属性の順と引用符(`"`、`'`、なし)を問わない。
- 差し込む位置は、`<head>` の開始 tag の直後(なければ `<html>`、それもなければ doctype の直後)である。それより前に、meta の CSP(`http-equiv` が `Content-Security-Policy`)か作者の script があれば、そのうち最初のものの直前にする(F03-AC151)。meta の CSP は、その要素より後ろの内容にだけ効くので、前に置いた script は、作者の CSP が何を許すかに関わらず動く。作者の最初の script より前に置くのは、History API の関数を、スライド自身の script より先に包むためである。
- 作者の meta の CSP は読まず、書き換えない(F03-AC152)。差し込んだ `<script>…</script>` のほかは、置いた byte のままである。以前は、meta の CSP の後に置き、CSP に差し込む script のハッシュを足していた(2026-11-25 にやめた。#458)。作者の CSP を書き換えずに済み、CSP の読み取りと調整の分岐(文字参照や meta の数で差し込めない場合)もなくなった。
- meta の CSP は、差し込んだ script が動いた後に読まれる内容には効き続ける。差し込む script は通信せず(`fetch` などを使わない)、親への `postMessage` と History API の包みと event の受け取りだけを行うので、作者の `connect-src` などに止められない。
- script を `<meta charset>` より前に置くことがある。配信は HTML を `text/html; charset=utf-8` で配るので、文字コードの判定は header で決まり、変わらない。
- 差し込まずに、置いた byte のまま配るもの(F03-AC153): 5MB(1 ファイルの既定の上限、`MAX_INJECTED_BYTES`)を超えるファイル、UTF-8 として読めないファイル(配信は HTML を UTF-8 として配る)、NUL の byte を含むファイル(UTF-16)、ISO-2022 の escape sequence(ESC の後に `$`・`(`・`)` など。ANSI の色付けの `ESC [` は数えない)を含むファイル(ISO-2022-JP)、`<head>`・`<html>`・先頭の doctype のどれもない断片。meta の CSP の値と数は、差し込めるかどうかに関わらない。
- 差し込みは、応答のたびに行い、結果を cache しない。読み取りと書き直し(1 か所に挟んで 1 度だけつなぐ)は、ファイルの大きさに比例する時間で終わる。閉じない tag や meta の CSP で埋めた 5MB の入力で、時間をテストしている(`src/pages/inject.performance.test.ts`)。
- 作者の CSP のほかに、配信の HTTP の header の CSP(`sandbox …; worker-src 'none'; frame-ancestors …`)がある。こちらは置き場所に関わらず、差し込んだ script にも効く。script を制限しないので、変えない。`worker-src` は、一般公開のファイルについて、サービスの Service Worker の URL だけを許す([一度開いたスライドを手元に残す実装設計](f37-offline-reading.md#版の-origin-の-cspd-96))。
- 公開中の版の `index.html` の `ETag` は、`W/"<sha256>-p3-<ハッシュの先頭 16 文字>"` である(`injectedValidator`)。ハッシュは、差し込む script の文字列の SHA-256(`scriptHashSource`)で、環境ごとに 1 つの値になる。置いたファイル、差し込みの規則の版(`INJECTION_REVISION`)、差し込む script の 3 つで、配る byte が決まる。どれかが変われば `ETag` も変わり、変わらなければ、ファイルを読まずに `304` を返せる。差し込まなかったファイルも、同じ形の `ETag` になる。差し込みの規則を変えるときは `INJECTION_REVISION` を上げる(meta の CSP の前に置くようにしたとき、`p1` から `p2` にした。前の規則で配った byte を `304` にしないため)。
- 内部 cache(`ContentFiles`)は、置いたファイルの byte をそのまま持つ。差し込みは、内部 cache から読んだ後に、応答のたびに行う。差し込む script が変わっても、内部 cache を捨てずに済む。`304` で済む再訪問では、差し込みも行わない。
- 作者だけが開ける版も、同じく差し込む(R2 から直接読み、cache しない)。作者が自分の版の viewer でページを送ると、アドレスバーが変わる。
- 埋め込み(`/embed/@handle/slug`)の枠では、スライドの親(埋め込みのページ)が最上位の文書でないので、script は何も伝えない。表紙とページの撮影は、版の origin を最上位の文書として開くので、script は何も伝えない。撮影は、これまでどおり `/#6` で開いて撮る。

### ツールごとの読み替え

reveal.js の読み替え(縦のスライドを含む。#709)と、Slidev の読み替え(#711。下の「Slidev」)と、suraido.js の読み替え(#713。下の「suraido.js」)を実装した。以降は、実装した部分と、実装の前に調べたことを分けて書く。

#### 実装したもの(reveal.js)

- 構成: ページ番号の読み書きの純粋な処理は `src/pages/reading.ts` の `READING_SOURCE`(関数の定義の文字列)に置く。差し込む script は 1 つの文字列として配るので、関数をそのまま import できないためである。`script.ts` がこの文字列を script の中に埋め込み、テストは同じ文字列を `new Function` で動かす(`src/pages/reading.pure.test.ts`)。文書やツールの API に触れる部分(`window.Reveal`、event)だけが `script.ts` に残る。Worker の中では `new Function` を使えないので、`reading.ts` は文字列を持つだけで、実行しない。
- 判定: `window.Reveal` が、`isReady`・`getIndices`・`slide` を持つ関数として存在し、`.reveal .slides` が文書にあり、`isReady()` が真であること(ツールが公開している API と markup)。題名や本文の語は見ない(F03-AC196。`src/preview/page-script.browser.test.ts`)。差し込む script は `<head>` の先頭で動き、その時点では reveal.js の script がまだ読まれていないので、判定は reveal.js 自身の `ready` event(`.reveal` から document まで bubble する)と、`load` と、script が動いた時点の 3 つの時点で試す。1 度判定できたら、以後は同じツールとして読む。
- 開くとき: 差し込む script が動く時点の fragment が、1 から 9999 の整数(`#3`)なら、それを「渡されたページ」として覚える。reveal.js は、起動のときに fragment を 1 度だけ、0 始まりの番号として読む(`#3` は 4 枚目)ので、`ready` の時点で、渡されたページの slide に `Reveal.slide(h, v, -1)` で移す。`hash: true`・`hashOneBasedIndex: true` の設定は見ない(`slide` の引数は設定に依らない)。移るときは、`.slides` に `no-transition` を足して、移動のアニメーションを見せない。`ready` の前は slide が描かれず、移るのは `ready` の event の中(同じ task)なので、4 枚目は見えない。
  - 第 3 引数の `-1` は、fragment(1 つずつ出す要素)を 1 つも出していない状態を指す。省略すると、reveal.js は、後ろの slide から前の slide へ戻るときと同じに、その slide の fragment をすべて出す。`#3` で 4 枚目が先に開く場合(0 始まりの読み)がこれに当たり、3 ページ目が、fragment が出きった形で開いてしまう(F03-AC190 の fixture で再現した)。
  - 渡されたページが slide の数を超えるときは、最後の slide に移る。
- 表示中のページ: `Reveal.getIndices()` の横の位置を 1 始まりにしたもの。fragment(`f`)は数えない(F03-AC190)。`slidechanged` event で通知する。`hash: false`(既定)でも、`hash: true` でも、`hashOneBasedIndex` の有無でも、URL を読まずに API から読むので、同じ結果になる(F03-AC187〜F03-AC189)。
- 縦の slide: `.slides > section` の列ごとに、中の `section` の数(なければ 1)を数え、読む順の通し番号をページ番号にする(`pageOfSlide`・`slideOfPage`。F03-AC199〜F03-AC201)。reveal.js 自身の `getSlidePastCount` は使わない。global の API に頼らず、DOM の構造と `getIndices()` の `h`・`v` だけで決まり、純粋な処理としてテストできるためである。1 列目が 1 枚、2 列目が縦に 3 枚、3 列目が 1 枚のスライドは、1・2・3・4・5 ページで、縦の列の下から右へ送ると 4 から 5 になる。縦の列が先頭にある出力、末尾にある出力(`[2, 1, 2]`)も、全部のキー操作のあとで、表示中の slide の番号とアドレスが合うことを確かめた。
- `ETag`: 差し込む script は、これまでどおり `viewerOrigin` だけを持つ 1 つの文字列で、どのスライドにも同じである。判定は script の中で行うので、`ETag` の決め方は変わらない。script の文字列が変わるので、`ETag`(`scriptHashSource`)は変わり、前の script で配った byte を `304` にしない。
- 読み替えない出力: global の `Reveal` がない出力(`import Reveal from './reveal.mjs'` で `new Reveal().initialize()` を呼ぶ ES module)は、読み替えない。起動を呼んだ instance に、差し込む script から届く手段がないためである。そのスライドは、これまでどおり `#3` を 1 始まりの番号として通知し、reveal.js は 4 枚目を開く(確かめた: `/@owner/<slug>/3` で 4 枚目が出て、めくってもアドレスバーは `/3` のまま)。F03-AC187〜F03-AC190 は、global の API で読み込むスライド(reveal.js の starter の形)で確かめた範囲である。2026-11-28 に、依頼者が、読み替えない範囲として受け入れると決めた。ヘルプの「ページ番号の決まりを知る」に、制限として書いた。実際に困る作者が出たら、別の issue で扱う。

#### 実装したもの(Slidev)

- 判定: `<meta property="slidev:version">`。差し込む script は `<head>` の先頭で動き、その時点では meta がまだ読まれていないので、`MutationObserver` で、parser が meta を足した時点を待つ(`DOMContentLoaded` と、script が動いた時点でも試す)。Slidev 自身の module は、文書を読み終えたあとに動くので、その前に、アドレスを書き換えられる。
- 開くとき: Slidev の router は path を読み、`/` を `/1` に送り、fragment を捨てる。そこで、渡されたページ(`#3`)があり、path が `/` のときだけ、`history.replaceState` で path を `/3` にする(network の要求は起きない)。`?` 以降は残す。
- 表示中のページ: path の `/N`(1 始まり)。`/` は 1。`/presenter/3`、`/overview`、`/entry` などは何も伝えない。fragment が `#/` で始まるとき(`routerMode: hash`)も、何も伝えない(仕様の未決事項。これまでどおり読む)。
- **確かめて、止まっていること(#711 の「確認」)**: Slidev は、めくると枠の path を `/4` に書き換える。版の origin の `/4` にファイルはないので、枠が `/4` のまま文書として読み込まれると 404 になる。実物(ローカルの Worker、公開した版)で viewer を開き、2 回めくったあと、viewer を読み込み直し、履歴を戻り、進めた結果: **Chromium では、履歴を戻る(`page.goBack()`)と、枠が `/4` を文書として読み込み、404(`Not found`)になる**(進めても `/5` で 404)。viewer の読み込み直しは、枠が `/#5` から開き直されるので、404 にならない。Firefox では、読み込み直し、戻る、進むのどれでも 404 にならない。WebKit は、手元の実行が終わらず、確かめられていない。仕様の「作らないこと」に関わる(どの path でも `index.html` を返すと、転送の再現になる)ので、足さない。**2026-11-28 に、依頼者が、制限として受け入れると決めた**。ヘルプの「ページ番号の決まりを知る」(`sharing/page-numbers`)に、事実のまま書いた。viewer 側で、履歴の移動後に枠が 404 にならないようにすることは、別の issue([#723](https://github.com/piconic-ai/slide/issues/723))で扱う。

#### 実装したもの(suraido.js)

- 判定(実行時): ビルドした `index.html` に印がない(`<div id="root">` と、名前に hash の付いた script と CSS だけ)ので、動き出した後に判定する。deck 自身が実行時に設定する、次の 2 つがそろったとき、suraido.js の出力と判定する。(1) root の inline style に `--suraido-scale` がある(deck が、window に合わせて大きさを決める `fit()` で書く)。(2) root の CSS のカスタムプロパティ `--suraido-fg` と `--suraido-bg` が空でない(テーマの CSS。`getComputedStyle`)。片方だけでは判定しない(テーマの CSS にその名前が書いてあるだけの手書きのスライド、script が `--suraido-scale` だけを書く手書きのスライドを読み替えない。F03-AC195。`page-script.browser.test.ts`)。スライド自身の要素は見ない: 組み込みの layout(`<Pad>`。class `suraido-pad`)を使わず、通常の HTML だけを返すスライドには、suraido.js の名前の class も `data-suraido-*` の属性もないため、判定の条件にすると、そのスライドが読み替えられない(#724 の Pullfrog の指摘。実物の bundle から `suraido-pad` を変えた出力で再現し、テストに足した。`suraido-plain`)。
- 判定する時点: `MutationObserver`(DOM が足されるたびと、root の style が変わるたび)、document の `load` event(capture。CSS の `<link>` が読み終わったとき)、window の `load` の 3 つで試す。判定できたら、observer をやめる。
- 開くとき: suraido.js は、起動のときと `hashchange` のときに、fragment を 0 始まりの番号として読む(`#2` が 3 ページ目)。判定できたとき、渡されたページ(`#3`)があり、fragment が、そのページを 0 始まりで書いたもの(`#2`)でなければ、`location.replace` で fragment を `#2` に直す。`hashchange` が起き、suraido.js が 3 ページ目へ移る。
- 表示中のページ: fragment の `#N`(0 または 1〜9998)に 1 を足す。`#0` は 1 ページ目で、アドレスバーはページ番号のない形になる(F03-AC186)。名前を付けたページ(`#intro`)とステップ(`#2.1`)は、何も伝えない(仕様の未決事項。これまでどおり)。
- 見え方の実測(Chromium、実物の出力、ローカルの Worker。CSS と bundle の読み込みを 0〜900ms 遅らせた 4 通り): 判定が済むまで、suraido.js は渡された `#3` を 0 始まりで読み、4 ページ目を作る。DOM の上では、4 ページ目の文字が、**4〜16ms の間**だけ出て、そのあと 3 ページ目に直る(CSS が先に読まれ、bundle が遅いときが 16ms で、1 フレームに当たる。描画されたかは、DOM の記録だけでは確かめていない)。viewer へ伝えた番号は、どの通りでも `[3]` だけで、アドレスバーは 1 度も `/4` にならなかった(判定の前の通知は、渡された `#3` を 1 始まりで読んだ値で、正しい)。Firefox・WebKit でも、開く、めくる、1 ページ目へ戻る(`/3` → `/4` → 番号なし)が、期待どおりに動いた。

#### 同じページ番号を渡す 3 か所(#712)

- 記事のページの画像(F03-AC193): `public/share.js` は、枠の fragment を書き換える代わりに、枠へ `{ type: 'slide:open', page }` を `postMessage` で送る(`OPEN_MESSAGE`)。
  - 受け取る側は、差し込む script である。読み替えるツールだと分かっていれば、そのツールの「開く」でページを開く。分からなければ、これまでと同じく、版の origin のトップに fragment(`#N`)を付けた URL へ移る。peitho が query に持つページを、この移動で落とすためである。
  - 受け取った script は、要求の `id` を付けた `{ type: 'slide:opened', id }` を返す(`OPENED_MESSAGE`)。
  - `share.js` は、返事の待ちを要求ごとに `id` で持つ。新しい要求を出すと、古い待ちをやめる。500ms 以内に続けて押したとき、返事が済んだ要求のために枠が動かないようにするためである。
  - 返事が 500ms 以内に来ないスライドは、差し込む script を持たない。差し込まずに配る HTML の断片が当たる(F03-AC153)。このとき `share.js` は、これまでどおり枠を `/#N` へ移す。
  - 方式を変えた理由: Slidev はページを path で持つので、枠の fragment だけを書き換えても動かない。枠の path が `/3` のときに `/#5` を設定すると、文書が読み込み直されるか、何も起きないかが、押す順で変わった。
  - 送る相手は viewer の枠だけである。script が受け取るのは、viewer の origin から来た message だけである。
- ページの画像の撮影(F03-AC194)と埋め込み(F03-AC198): 差し込む script は、次の 2 つの場合にも、ツールの判定と「開く」を行う。
  - スライドの親が最上位の文書でないとき(埋め込み)。
  - スライド自身が最上位の文書のとき(撮影)。
  - この 2 つでは、ページを viewer に伝えず、offline の連携もしない(`viewed` が偽のとき)。タッチでのページ送りも、枠の中(`framed`)だけで登録するので、最上位の文書には付かない。
  - 撮影は、これまでどおり `shotLocation`(`/#N`)で版の origin を開く。読み替えるツールのスライドでは、「開く」が働き、N ページ目が写る。
- `PAGE_SHOT_REVISION` を `p1` から `p2` に上げた。読み替える前に撮った、ページ番号が 1 つずれた画像を、撮り直すためである。
- テスト(`src/preview/real-tools.browser.test.ts`。Chromium、実物のツールの出力): suraido.js、reveal.js、Slidev の 3 つで、次を確かめる。
  - 記事の画像を 3、5、3 の順に押すと、その順のページが出る(F03-AC193)。
  - 版の origin を最上位の文書として `/#3` で開くと、3 ページ目が出る(F03-AC194)。
  - 他のサイトのページに入れた `/embed/@owner/<slug>/3` を開くと、3 ページ目が出る(F03-AC198)。
  - 読み替えを外すと、撮影と埋め込みのテストは失敗する。外して失敗を確かめたのは、撮影のほうである。
  - 押す操作は、リンクの `click()`(page の script が見る click)で行う。画面の座標で押すと、viewer が滑らかにスクロールするために、外れることがあるからである。

#### 実装の前に調べたこと

[URL を渡して読んでもらう](../features/f03-sharing.md)の F03-AC184〜F03-AC201 を作るときの出発点として、決まっていることと、実物の出力で観測したことを書く。計画は [#694](https://github.com/piconic-ai/slide/issues/694) と、そこから切った issue にある。

- 方針(2026-11-27、依頼者): ページの持ち方が slide の決まり(1 始まりの `#6`、peitho の `?slide=6`)と違うツールは、サービスが読み替える。作者のファイルは変えず、作者にツールの設定を求めない。ツールごとの読み取りを、ページを伝える script(`src/pages/script.ts`)に足す。[開発設計](design.md#deployment)の「manifest とページ」にある adapter の案(`ready`、`getPage`、`goToPage`、`onPageChanged`)が、ツールごとに持つ役割として近い。どのツールの出力かは、サービスが出力の手がかりで判定する。
- 読み替えは 2 方向に要る。スライドから viewer へは、表示中のページを読むところ(`pageScript` の `pageOf`)。サービスからスライドへは、ページ番号を渡して開くところで、いまはどれも `/#6` を渡している。viewer の枠の URL(`src/share/answer-shared-routes.ts`。作者だけが開ける版は `/_preview/launch` の `page`)、記事のページの画像を押したときの移動(`public/share.js`)、ページの画像の撮影(`src/covers/shot.ts`)、埋め込みの枠の URL(`src/routes/embed/[...rest].get.ts`)の 4 つである。

実物の出力を置いて観測した、いまの動き(Chromium、ローカルの Worker・D1・R2。#703、#706、#707 のテストが記録した)と、判定の手がかりの候補は、次のとおり。

| ツール(版) | ページの持ち方 | `/@handle/slug/3`(枠に `/#3`)を開く | 右矢印を 1 回押す | 判定の手がかりの候補 |
| --- | --- | --- | --- | --- |
| suraido.js(0.5.0) | fragment に 0 始まりの番号(`#2` が 3 ページ目)。`history.replaceState` で書く | 4 ページ目が出る | 5 ページ目が出て、枠は `/#4`。アドレスバーは `/@handle/slug/4`(1 つ小さい) | ビルドした `index.html` には印がない(`<div id="root">` と、名前に hash の付いた script と CSS だけ)。ビルドした CSS が、`--suraido-*` のカスタムプロパティを 28 種類定義している(`:root` にもある)。動き出した後の DOM に、`data-suraido-*` の属性と `suraido-*` の class が付く |
| reveal.js(6.0.2、既定の設定) | `#/h/v/f`(0 始まり)。既定(`hash` を指定しない)では、めくっても URL を書かない | 4 ページ目が出る(`#3` を 0 始まりで読む) | 5 ページ目が出て、枠は `/#3` のまま。アドレスバーは `/@handle/slug/3` のまま | markup の `.reveal` の中の `.slides`。script を `<script src>` で読むスライドには global の `Reveal` があり、`getIndices`、`getHorizontalSlides`、`getVerticalSlides`、`slidechanged` の event を持つ |
| Slidev(`@slidev/cli` 53.2.0) | path(`/3`、1 始まり)。`/` を `/1` に直す | 1 ページ目が出る。枠は `/1#3`(`#3` は読まれない) | 2 ページ目が出て、枠は `/2`(fragment は消える)。アドレスバーは `/@handle/slug`(fragment が空なので、1 ページ目と受け取る) | `index.html` の `<meta property="slidev:version" content="53.2.0">` |

手がかりは候補で、決めていない。Slidev の `routerMode: hash` は、仕様の未決事項である。実装のときに確かめることは、次のとおり。

- suraido.js は、実行時に判定する(2026-11-27、依頼者)。差し込む script が、動き出した後の印(`--suraido-*`、`data-suraido-*`)を見て判定し、ページ番号を読み替える。差し込む script は `<head>` の先頭で動き、その時点では、CSS の `<link>` も bundle の script も、まだ読まれていない。そこで確かめること: suraido.js が渡された `#3` を読んで描く前に、判定を済ませられるか。済ませられないとき、開いた直後の表示がどう見えるか(4 ページ目が出てから 3 ページ目に直るのか、どのくらいの間か)と、その間に viewer へ別の番号を伝えないか。見え方は、仕様の未決事項である。置いたときに判定して覚えておく案は、後に回した。
- reveal.js の縦のスライドは、読む順の通し番号をページ番号にする(F03-AC199〜F03-AC201)。上の表の fixture は、縦のスライドを持たない。縦のスライドを持つ出力を fixture に足し、読む順の番号を何から読むかを確かめる(候補は、fixture の `dist/reveal.js` にある `getSlidePastCount`。reveal.js 自身のスライド番号の表示が使っている)。
- reveal.js を ES module で読み込むスライドには、global の `Reveal` がない。そのスライドで、表示中のページを何から読むか(`.slides` の中の `section.present` など)。
- 差し込む script は、いまは `viewerOrigin` だけを持ち、どのスライドにも同じ文字列である。`index.html` の `ETag` は、その文字列のハッシュで決まる(`injectedValidator`)。配信の側で判定して、ツールごとに違う文字列を差し込むなら、`ETag` の決め方も変わる。script の中で判定するなら、変わらない。
- 差し込む script は、作者の最初の script より前に動くので、渡された `#3` を、ツールが URL を読む前に、そのツールの綴りへ直せる位置にある。ただし、その時点では `<head>` の残りがまだ読まれていない(Slidev の meta は、差し込む位置より後ろにある)。
- ページの画像の撮影は、版の origin を最上位の文書として開く。埋め込みの枠では、スライドの親(埋め込みのページ)が最上位の文書でない。いまの script は、どちらでも何もしない(`parent === window || parent !== top`)。F03-AC194 と F03-AC198 には、そこでも、開くときの読み替えが要る(ページを伝えることは、これまでどおりしない)。
- 読み替えが入る前に撮ったページの画像は、ずれたページを写している。撮り直すには、撮影の cache の key に入る版(`src/covers/shot.ts` の `PAGE_SHOT_REVISION`)を上げる。
- Slidev は、めくると枠の path を `/4` に書き換える。版の origin の `/4` にファイルはないので、枠がその URL のまま文書を読み込み直すと 404 になる。viewer を読み込み直したときや、履歴を戻ったときに、ブラウザが枠の URL を復元するかを、3 つのブラウザで確かめる。
- #703、#706、#707 が足したテスト(`src/preview/real-tools.browser.test.ts` の `RECORDED`)は、上の表の動きを「現状の記録」として固定している。読み替えを足す PR で、そのツールの行を、受け入れ条件の ID を持つ、期待を確かめるテストに置き換える(reveal.js の行は #709 で、Slidev の行は #711 で、suraido.js の行は #713 で置き換え、`RECORDED` はなくなった)。

## 外部との通信

[知らない人のスライドも、安心して開ける](../features/f17-safe-viewing.md)の方針で、スライドから外部への通信は止めない。Web フォントや CDN の library を使うふつうのスライドが動かなくなるためである。止めているのは、枠の外へ出る操作(ページ全体の移動、別タブ、ダウンロード、form の送信、service worker)と、管理 origin の資格情報への到達である。

通信先を実測して読者に見せる仕組みは、作らない。一度は、Report-Only の CSP で読者のブラウザから通信先の報告を受け、viewer に一覧を出した(#133)。種類・URL・ページつきの表にする案(#139)も実装まで進めたが、どちらもやめた。理由は次のとおり。

- 表を見た読者に、何をしてほしいのかを説明できない。画面の裏で起きる通信を、読者が表から見抜くことは期待できない。
- 想定する脅威を特定できない。
- 見張れるのは、読者より多くを把握できる運営である。

外部と通信できること、通信先に IP アドレスと開いたことが伝わること、枠の中で入力した内容も送れることは、ヘルプの記事「知らない人のスライドを安全に開く」(`/help/safety/external-access`、`src/help/articles/safety/external-access.tsx`。ヘルプ全体の作りは[ヘルプ](#ヘルプ)を参照)に書く。問題のあるスライドには、[通報 #134](https://github.com/piconic-ai/slide/issues/134) と [運営による非表示 #135](https://github.com/piconic-ai/slide/issues/135) で対応する。

## 表紙の画像

スライドの表紙は 1 枚の画像で、トップページの一覧と、共有 URL を貼られたサービスのプレビュー（`og:image`）が使う。

読者の画面の言語に訳したトップの表紙は [F50 読者の画面の言語で表紙を撮り直す設計](f50-auto-translation.md#読者の画面の言語で表紙を撮り直す設計) に従う。

- 版が `<meta property="og:image">` で自分の画像ファイルを指すとき（[受領時に読む](f01-local-slice.md)）は、版の origin のその URL が表紙になる。
- 指さないときは、サービスが 1 枚目を撮る。`GET /covers/<deployment ID>.jpg`（管理 origin）が、[Browser Rendering](https://developers.cloudflare.com/browser-rendering/) の binding `BROWSER` を `@cloudflare/puppeteer` で動かして、版の origin を 1280×720 の画面で開いて JPEG にする（`src/covers/shot.ts`）。

`/covers/…` は毎回 D1 を読み、その deployment がいま共有 URL で見える版であるときだけ画像を返す。停止・置き換え後の版の表紙は 404 になる。撮影は、作者ファイルと同じく認可のあとで呼ぶ内部の cache 対象 entrypoint（`CoverShots`、`src/app/worker-routes.ts`）が行う。deployment の中身は変わらないので、cache の key は revision と deployment ID だけで、撮れた画像は長期に cache する。撮影の失敗（Browser Rendering の上限超過、15 秒以内に読み込みが落ち着かないスライドなど）は、内部では `503` を `public, max-age=60` で返し、同じ版を 1 分は撮り直さない。読者には `no-store` の `503` と `Retry-After` を返す。撮影の間に版が停止・置き換えされたときは、撮れた画像（版の origin のエラー画面）を cache せず 404 にする。同じ版への同時の要求は、Workers Cache が 1 回の撮影にまとめる（[Workers Cache の文書](https://developers.cloudflare.com/workers/cache/)）。`HEAD` は D1 の確認だけで答え、撮影しない。失敗の `503` が実際に 1 分 cache されるかは本番で確かめていない。読者には作者ファイルと同じく `Cache-Control: no-cache` と weak の `ETag` で返し、毎回 gateway で確かめ直す。停止・置き換えの後は、取得済みの表紙も次の取得で 404 になる。変わっていなければ撮影も内部 cache の読み出しもせず `304` を返す。経路は viewer と同じ per-IP の rate limit に入る。

撮影では作者の HTML が Cloudflare の browser の中で動く。開くのは一般公開中の版の origin だけで、誰でも開ける URL と同じものである。テストは `@cloudflare/puppeteer` を代役に置き換えており(`src/test-browser-setup.ts`)、実際の browser がスライドを描くことは、ローカルでは `verify-slide` で、本番では deploy 後に確かめる。

### 一覧に並べる、縮めた表紙

一覧では、表紙を縮めた画像で出せる(F44-AC52〜F44-AC55)。`GET /covers/small/<幅>/<deployment ID>.webp` が、その版の表紙(サービスが撮った 1 枚目か、版が指す自分の画像)を、幅 480px か 960px の WebP で返す。訳した表紙は `GET /covers/small/<幅>/<ja|en>/<deployment ID>.webp`、コミュニティが足した外部のスライドの表紙は `GET /covers/small/<幅>/external-talk/<番号>` である。

- 縮めるのは、[Cloudflare Images の binding](https://developers.cloudflare.com/images/optimization/binding/)(`IMAGES`)である。binding の応答は cache されないので、内部の cache 対象 entrypoint(`SmallCovers`)から呼ぶ。`SmallCovers` は、元の表紙を、それぞれの entrypoint(`CoverShots`、`ContentFiles`、`TranslatedCoverShots`)から受け取る。撮影の回数は増えない。
- cache の key は、revision、幅、元の表紙の内部の URL である。元の表紙の中身は変わらないので、縮めた画像も長期に cache する。
- 公開の確認は、縮めない表紙と同じに、毎回 D1 で行う。停止・置き換え・非表示のあとは 404 になる。読者には `Cache-Control: no-cache` と weak の `ETag` で返す。`ETag` は、元の表紙の内部の URL のハッシュである。その URL には、ファイルの置き場所が入ることがあるので、そのままは出さない。
- 縮められないとき(SVG などの読めない形式、月の無料の枠を使い切ったとき)は、元の表紙へ `302` で送る。元の表紙をまだ撮れないときと、読む途中で失敗したときは、送らずに `503` と `Retry-After` を返す。送ると、すぐにもう一度撮ろうとするためである。訳した表紙は、縮めない訳した表紙と同じ答えを返す。縮められなかったことは、変わらない理由(読めない形式、枠を使い切った)なら 1 時間、一時の失敗なら 1 分だけ覚える。
- 形式は、名前ではなく、先頭のバイトで見分ける。SVG は binding が縮めずに返すので、渡さない。
- 外部のスライドの表紙は、配布元の画像を Worker が読んで縮める。画像の URL は、縮めない `/covers/external-talk/<番号>` と同じに、配布元のページから見つける(`src/communities/external-cover-routes.ts`)。行き先の検査と上限は [外への通信](outbound-requests.md#外部の-url-を取りに行く口) にある。縮めた画像は、週ごとに作り直す(cache の key に、週の番号を入れる)。同じ URL のまま、画像が替わることがあるためである。縮められないときは、配布元の画像へ `302` で送る。画像を読めなかったときは、時間切れでも 1 時間は読み直さない。読むのを待つのは読者で、1 回が 10 秒かかることがあるためである。
- 本番で先に用意する資源はない。画像を Cloudflare に保存しないので、無料の枠(月に、初めて縮めた「画像と幅の組」が 5,000 まで)で使える。
- ローカルの開発サーバーとテストでは、Miniflare が同じ binding を手元で動かす(縮めることと形式を変えることだけができる)。

### 撮影の方法(Puppeteer)

撮影は、Browser Rendering の Quick Actions(`quickAction('screenshot')`)から、binding を `@cloudflare/puppeteer` で動かす形に変えた(D-140)。`puppeteer.launch(env.BROWSER)` で browser を開き、`page.setViewport`・`page.goto`・`page.screenshot` で撮って、`finally` で `browser.close()` する。撮る大きさ(1280×720)、JPEG の品質(85)、待ち方(`networkidle2`、15 秒)、ページ番号の付け方(`/#6`)、予算、cache、失敗の扱い、公開を止めた版の扱いは、これまでと同じである(D-142)。`shotOptions`(`src/covers/shot.ts`)が値を持ち、撮影はそれを Puppeteer に渡す。撮影の途中で例外が出ても、`close()` が呼ばれ、session は残らない。

- 理由: Cloudflare の文書では、Quick Actions はローカルの開発サーバーでは動かず、`--remote` か binding の `"remote": true` が要る。Puppeteer / Playwright / CDP で binding を使う形は、開発サーバーがローカルに Chrome を立てて動く(`vite dev` も同じ)。開発者が本番に触れずに表紙を撮れる。
- Puppeteer と Playwright のどちらか: `@cloudflare/puppeteer` にした。これまでの待ち方 `networkidle2`(接続が 2 本以下で 500ms 続いたら落ち着いたと見なす)が、そのまま `waitUntil` に使える。Playwright の `networkidle` は 0 本が基準で、待ち方が変わる。リポジトリの `playwright`(ブラウザのテスト用の devDependency)とは別の物で、版を固定した(`2.0.1`。内部は Puppeteer 25 系)。
- `cloudflare.config.ts` の `compatibilityFlags` に `nodejs_compat` を足した(ライブラリが Node の API を使う)。`browser` の binding の名前(`BROWSER`)と、`remote` ではなくローカルで動く設定は変えていない。
- 料金と上限(2026-11 時点の文書による): Quick Actions は browser hours だけの課金で、Puppeteer などの Browser Sessions は browser hours と同時に開く browser の数の両方の課金になる。Workers Paid では、browser hours は月 10 時間まで含み、超えると 1 時間あたり $0.09。同時に開く browser は 10 まで含み(日ごとの最大値の月平均)、超えると 1 つあたり $2.00。上限は、Workers Paid が同時に 200 まで・新しい browser は毎秒 3 つ、Workers Free が同時に 3 まで・新しい browser は 20 秒に 1 つ。Quick Actions の上限は、Paid が毎秒 30 要求、Free が 10 秒に 1 要求である。原文のページには版ごとの撮影予算があり、表紙にはない。本番の最大値は確かめていない。上限を超えると browser を開く `launch` が失敗し、撮影の失敗として `503` になる。
- 読んだ文書: [Playwright](https://developers.cloudflare.com/browser-rendering/playwright/)、[Puppeteer](https://developers.cloudflare.com/browser-rendering/puppeteer/)、[制限](https://developers.cloudflare.com/browser-rendering/limits/)、[料金](https://developers.cloudflare.com/browser-rendering/pricing/)。
- 時間の上限: 撮影の上限は、ページを開いてから画像になるまでの全体で 25 秒(`SHOT_DEADLINE_MS`、`src/covers/shot.ts`)である。ページが落ち着くのを待つ 15 秒(`goto` の `timeout`)に、描く数秒を足した。超えたら撮影を諦めて browser を閉じ、版の失敗(`503`、`public, max-age=60`)にする。作者の HTML が、load の後に `alert()` を出す、または止まらない loop に入ると、`screenshot` は応答せず、Puppeteer の `protocolTimeout`(約 180 秒)まで browser を占有する。それを防ぐために、ダイアログは `dialog.dismiss()` で自動で閉じ、全体に上限をかけた。`browser.close()` はそれ自体に 5 秒の上限(`CLOSE_DEADLINE_MS`)を置く。
- close の失敗: `browser.close()` が失敗しても(session がすでに切れたときなど)、撮れた画像は返し、撮影の失敗はその失敗のままにする。close の失敗は `console.warn` に記録するだけである。popup、新しいタブ、ダウンロードは、browser の close で session ごと閉じる。
- browser を開けない失敗: `launch` が失敗するのは、新しい browser の上限(Workers Paid は毎秒 3 つ)に達したときなど、版ではなく全体の混雑や service の不調である。プロフィールの 100 枚のカードが同時に表紙を求めると、4 枚目から失敗しうる。この失敗は、版の失敗として 1 分 cache せず、内部では `503`、`Cache-Control: no-store`、`Retry-After: 5` を返す(`BROWSER_BUSY_HEADERS`)。読者への応答も `no-store` の `503` で、`Retry-After` は 5 になる(撮影の失敗は 60)。撮り直しは、カードが次に表紙を求めたときに行う。
- 範囲外: 作者が表紙を選ぶ・アップロードする仕組み、撮影の予算と cache の期間の変更。

## ページの画像

[説明したいページを画像付きで共有する](../features/f05-page-ogp.md)のための設計である。ページ番号つきの共有 URL(`/@handle/slug/6`)のカードに、そのページを撮った画像を出す。

### 対象の版

公開中のすべての版のページを撮る。どの版のトップの `index.html` にも、配るときにページを伝える script を差し込むので([差し込み](#差し込み))、`#6` の形でページを持つスライドなら、作者が何もしなくてもページが伝わるためである。作者だけが開ける版は撮らない(撮影は公開中の版の origin だけを開く)。

- 以前は、アップロードの確定時に `index.html` が `/_preview/pages.js` を読み込んでいるかを読み、D1 の `page_script_deployments` に記録して、行がある版だけを撮っていた。差し込むようになって読み手がなくなったので、`0047_drop_page_script_deployments.sql` で表ごと消した。行は版の `index.html` から導いた値だけで、ほかの情報を持たない。
- 差し込めなかった版(断片、UTF-8 でないなど)や、fragment をページ番号に使わない版も撮る。番号つきの URL は、ふつう script が伝えた番号から viewer が作るので、そうした版で番号つきの URL が出回ることは少ない。手で書いた番号なら、ブラウザが `#6` で描いたものを撮る。撮影の予算(下の「配信」)は変えない。

### 撮影と cache の鍵

ページは、表紙と同じ仕組み(`CoverShots`、`src/covers/serve-routes.ts` の `takeCoverShot`)で、必要になったときに撮る。アップロードの時点では撮らない。

- 撮る対象は、表紙か、ある版の 1 ページかのどちらかで、`ShotTarget`(`src/covers/shot.ts`)で表す。撮るページは 1 から 200(`MAX_SHOT_PAGE`)まで。
- ページは、版の origin の `/#6` を、表紙と同じ画面(1280×720)と同じ待ち方で開いて撮る。viewer が本体の枠に渡す URL と同じ綴りである。`#6` 以外の綴りには対応しない。総ページ数は取らないので、スライドにないページ番号でも、ブラウザが描いたものを撮る。
- 内部 cache の鍵は、表紙が `https://cover-shots.internal/v2/<deployment ID>`、ページが `https://cover-shots.internal/p2/<deployment ID>/<ページ番号>` である。版・ページが同じなら鍵は 1 つで、違えば鍵も違う。
- 撮影の版は、表紙(`COVER_SHOT_REVISION`、いまは `v2`)とページ(`PAGE_SHOT_REVISION`、いまは `p2`。読み替えるツールのスライドで、ページ番号が 1 つずれたページを撮っていた画像を撮り直すため、`p1` から上げた。F03-AC194)で分けた。ページの撮り方だけを変えるとき(ページを開いてからの待ち方など)は `PAGE_SHOT_REVISION` だけを上げる。このとき、すでに cache にある表紙は捨てない。画面の大きさや画質のように両方に効く変更では、両方を上げる。2 つの版の文字列は重ならないので、片方の鍵がもう片方として読まれることはない。
- 撮れた画像は、表紙と同じく長期に cache し、`Cache-Tag: deployment-<deployment ID>` を付ける。失敗は `503` を `public, max-age=60` で返し、同じ版の同じページを 1 分は撮り直さない。あるページの失敗は、ほかのページと表紙の鍵には影響しない。
- 撮影の間に版が停止・置き換えされたときは、撮れた画像を cache せず 404 にする。表紙と同じである。

実際の browser が `#6` のページを描いて撮れることは、ローカルでは確かめられない。テストは binding を代役に置き換えており、どの URL を開くか、答えをどう扱うかだけを確かめている。deploy 後に確かめる。

### 配信

`GET /covers/<deployment ID>/<ページ番号>.jpg`(管理 origin、`src/routes/covers/[deployment]/[file].get.ts`)が、ページの画像を返す。認可、cache、`HEAD`、rate limit の扱いは、表紙(`/covers/<deployment ID>.jpg`)と同じにしてある。

- 毎回 D1 を読み(表紙と同じ `isPublicDeployment` と、`src/covers/store.ts` の `readPageSource`)、その deployment がいま共有 URL で見える版であるときだけ答える。停止した版、置き換えられた版、運営が非表示にしたスライドの版は 404 になる。内部 cache を読む前に確かめるので、cache に画像が残っていても返さない。
- 1 から 200 の整数でないページ番号(`0`、`201`、`06`、`-6`、`1.5`、文字)は 404 で、撮影しない。viewer はこれらの URL を `og:image` に出さない。
- 読者には `Cache-Control: no-cache` と weak の `ETag`(`W/"page-p1-<deployment ID>-<ページ番号>"`)で返す。変わっていなければ、撮影も内部 cache の読み出しもせずに `304` を返す。`HEAD` は D1 の確認だけで答え、撮影しない。
- 経路は `/covers/` の下なので、表紙と同じ viewer の per-IP の rate limit に入る(`src/site/rate-limit-policy.ts`)。
- 同じ版・同じページへの同時の要求は、内部 cache の同じ鍵を尋ねる。1 回の撮影にまとめるのは、表紙と同じく Workers Cache である。テストは、同時の要求が同じ鍵を使うことと、鍵ごとに 1 度だけ答えを作る代役の cache の下で撮影が 1 回になることを確かめている。実際の Workers Cache がまとめることは、本番で確かめていない。

新しく撮るページの数には、版ごとの上限を置く。1 つの版につき 1 分に 6 ページまでである(`PAGE_SHOT_RATE_LIMITER`、`cloudflare.config.ts` の `limiter(...)`。値は `src/covers/shot.ts` の `PAGE_SHOTS_PER_MINUTE` と同じにする)。

- 理由: 撮影の失敗は鍵ごとに 1 分しか覚えない。表紙だけなら「1 つの版につき 1 分に 1 回」で済むが、ページの鍵は版ごとに 200 個あり、互いの失敗を知らない。通信が落ち着かないスライドの `1.jpg` から `200.jpg` を毎分尋ねると、1 つの IP から毎分 200 回、browser を 15 秒ずつ動かせてしまう。viewer の rate limit(1 つの IP から毎分 5,000,000 回)では止まらない。
- 数えるのは接続元ではなく版(`page-shots:<deployment ID>`)である。原文のページは拠点ごとに毎分 6 回が目安で、版と訳先の組ごとに数える翻訳画像とは鍵も枠も分ける。
- 数える場所は、内部 cache の後ろの entrypoint(`takeCoverShot`)である。ここは cache に答えがないときだけ動くので、撮影済みのページと、まだ覚えている失敗は数えない。読まれているページの配信は、上限にかからない。
- 上限を超えたページは撮らず、内部では `no-store` の `503` を返す。試していないので、失敗として 1 分覚えることもしない。読者には、下の「撮影に失敗したとき」と同じく表紙を返す。枠が空けば、次の要求で撮る。
- 表紙は数えない。表紙は版に 1 枚で、失敗を 1 分覚えるためである。
- binding は Cloudflare の拠点ごとに数えるので、正確な上限ではなく、乱用を抑える目安である。初めて共有されたスライドで、1 分に 7 ページ以上が同時に貼られると、超えた分のカードは、取り直されるまで表紙になる。

あるページの撮影に失敗したとき(Browser Rendering の上限超過、15 秒以内に読み込みが落ち着かないスライドなど)は、`503` ではなく、そのスライドの表紙を返す。カードに何も出ないより、表紙が出るほうがよいためである。

- 版が自分の画像を表紙に指しているときは、その画像の URL(版の origin)へ `302` で送る。画像は版のファイルで、管理 origin からは配らないためである。
- 指していないときは、サービスが撮る表紙(内部 cache の表紙の鍵)を `200` で返す。表紙も撮れないときは、表紙と同じ `503` と `Retry-After: 60` を返す。
- 代わりに返す表紙は、そのページの画像ではない。`ETag` を付けず、`Cache-Control: no-store` で返すので、ページの画像として `304` で確かめ直されることも、cache に残ることもない。次の要求で、もう一度ページを尋ねる。ページの失敗は内部で 1 分 cache されているので、その間は撮り直さずに表紙を返す。
- 撮影の間に版が停止・置き換えされたとき(内部の答えが 404)は、表紙を返さずに 404 にする。

### viewer の `og:image`

viewer(`src/share/answer-shared-routes.ts`)が `og:image` に出す画像は、`src/share/cover.ts` の `previewImageUrl` が決める。入力は、共有 URL のページ番号(なければ null)と、版が指す表紙である。

| 共有 URL | `og:image` |
| --- | --- |
| 番号なし(`/@handle/slug`) | 表紙(これまでと同じ) |
| 番号つき、1 から 200 | そのページの画像(`/covers/<deployment ID>/<ページ番号>.jpg`) |
| 番号つき、201 以上 | 表紙 |

- 作者だけが開ける版の viewer は、番号つきの URL でも表紙を出す。ページは公開中の版だけを撮るためである。
- 版が `og:image` で自分の画像を表紙に指していても、番号つきの URL ではページの画像を出す。表紙の画像では、どのページの話かが伝わらないためである。
- `/@handle/slug/1` は番号つきの URL なので、1 ページ目を撮った画像を出す。viewer は 1 ページ目のアドレスを番号なしにそろえるので、読者がこの URL を共有することは少ない。
- viewer を返す時点では撮影しない。画像は、貼られたサービスが `og:image` の URL を取りに来たときに撮る。
- 201 以上の番号でも、スライドはそのページから開く(`#201` を渡す)。変わるのは画像だけである。

## ヘルプ

第四スコープで、ヘルプは 1 枚のページの節から、したいことごとの記事に分かれた。ページの作り、記事の持ち方、検索は [ヘルプの枠の実装設計](f36-help-frame.md) に書く。ここには、第三スコープまでの節が何を事実の出どころにしていたかを残す。節の「記事」への移し先は、その文書の対応表にある。

| 変更の前の節 | 事実の出どころ |
| --- | --- |
| 置き方 | `src/uploads/limits.ts`、`src/drops/root.ts`、[ドロップして置くための実装設計](f22-browser-drop.md) |
| ページごとの共有 | [ページの画像](#ページの画像)、`src/share/path.ts` の `MAX_PAGE`、`src/covers/shot.ts` の `MAX_SHOT_PAGE` |
| 引用 | [引用の実装設計](f24-citations.md) |
| ブログへの埋め込み | [埋め込みの実装設計](f25-embed.md) |
| AI エージェントから置く | [AI エージェントから置く実装設計](f23-agent-upload.md)、`src/mcp/files.ts` の `MAX_ARGUMENT_BYTES` |
| フォロー | [フォローの実装設計](f21-follow.md) |
| イベントの発表 | [イベントの発表の実装設計](f29-event-talks.md) |
| コミュニティ | [コミュニティの実装設計](f30-communities.md)、`src/communities/` の上限の定数、`src/handles/hold.ts` の `HANDLE_HOLD_SECONDS` |
| ブロック | [ブロックの実装設計](f32-block.md) |
| 安全について | 「知らない人のスライドを安全に開く」の記事(`src/help/articles/safety/external-access.tsx`)。中身は変えていない |
| 規約、プライバシー | `/terms`、`/privacy` へのリンクだけを置く記事。本文は、ここでは持たない |

- 上限と、ページ番号の範囲は、手で書かずに、実装の定数から本文に入れる(`src/help/numbers.ts` の `helpNumbers`)。定数が変わると、ヘルプも変わる。ブラウザが送る前に断る `VERSION_LIMITS` と、サービスの既定の上限が食い違わないことは、`src/help/moved-content.pure.test.ts` が確かめる。
- 画面の文言は、日本語と英語の両方を同じ構造で持つ。ボタンや見出しの名前は、画面の側の文言(`src/drops/text.ts`、`src/publication/panel.tsx` など)に合わせる。画面の文言を変えたら、ヘルプも直す。
- 画面からヘルプへのリンクは、記事の URL を指す(`/help/<狙い>/<記事>`)。いまは、記事の編集のページが `/help/articles/markdown` を、コミュニティを作るページが `/help/community/create-community` を、ブロックの確認のページが `/help/safety/block-user` を指す(フッターは `/help` を指す)。単独で置くリンクは、`HelpArticleLink`(`components/HelpArticleLink.tsx`)で作り、押せる高さ 44px の `help-link` の class を持たせる。記事の名前を変えるときは、リンク元を探して直す(`src/help/links.integration.test.ts` が、行き先の記事があることを確かめる)。
- 「安全と規約」の一覧から、別のページ `/help/bot`(`src/site/help-bot-page.ts`)へのリンクを置く。Luma の配信を読む User-Agent が指すページで、読むもの、間隔、目的、問い合わせ先を書く。数は `src/feeds/limits.ts` の定数から出す([Luma の配信の実装設計](f33-luma-feeds.md))。
- 規約とプライバシーポリシーは、このときは仮のページで、本文は変えていない(2026-11-27 に初版を出した)。ヘルプに書いたことと、それらの本文の食い違いは、PR の「人の確認」に挙げた。
