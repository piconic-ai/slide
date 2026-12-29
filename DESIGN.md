---
version: beta
name: slide
description: HTML スライドを共有する場所 slide.community の UI。サイトは白と黒で静かに保ち、色はスライドが持つ。かたちで何かが分かり、集まると賑やかになる。
colors:
  ink: "#000000"
  paper: "#ffffff"
  ink-soft: "#595959"
  dash: "#8c8c8c"
  fog: "#ebebeb"
  zone: "#fafafa"
  danger: "#c4161c"
  on: "#ffd23c"
  focus: "#5b8cff"
typography:
  large:
    fontFamily: Outfit, "LINE Seed JP", "Hiragino Sans", "Noto Sans JP", sans-serif
    fontSize: clamp(30px, 3.9vw, 54px)
    fontWeight: 800
    lineHeight: 1.2
  medium:
    fontFamily: Outfit, "LINE Seed JP", "Hiragino Sans", "Noto Sans JP", sans-serif
    fontSize: clamp(26px, 2.8vw, 40px)
    fontWeight: 800
    lineHeight: 1.3
  small:
    fontFamily: Outfit, "LINE Seed JP", "Hiragino Sans", "Noto Sans JP", sans-serif
    fontSize: clamp(20px, 1.9vw, 27px)
    fontWeight: 800
    lineHeight: 1.3
  label:
    fontFamily: Outfit, "LINE Seed JP", "Hiragino Sans", "Noto Sans JP", sans-serif
    fontSize: 17px
    fontWeight: 700
    lineHeight: 1.35
  body:
    fontFamily: system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.85
  note:
    fontFamily: system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.7
rounded:
  slide: 0px
  panel: 18px
  pill: 99px
components:
  button-main:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: 52px
  button:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: 52px
  button-danger:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.danger}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: 52px
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: 26px
    height: 52px
  panel:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
---

# slide の UI デザイン

2026-12-25 に決めた新しいデザインである([#1563](https://github.com/piconic-ai/slide/issues/1563) の相談)。画面の移行は、[新しい見た目への移行](docs/dev/redesign.md) の 5 回に分けて進める。書体、色、大きさ、線と角の形は、2026-12-25 に全部の画面へ入れた(#1571)。値は `src/site/design-tokens.ts`、使い方は `src/site/page-style.ts` にある。**並びをまだ組み直していない画面を直すときは、並びをいまのままにして、直すところだけを直す。** 前の文書(色面、切り紙の図形、画面ごとの幅)は git の履歴にある。

見本は、[モック](https://github.com/piconic-ai/slide/pull/1567/artifacts/1) の「見本帳」にある。ほかの画面も、同じモックで見られる([モックの決まり](docs/dev/redesign.md#モック))。移行の 1 回目で、本物の部品でできた見本帳のページをリポジトリに作り、それを正本にする。この文書は、考え方と、値と、部品の選び方だけを持つ。

## 考え方

1. **置くだけで、さまになる。** 作者は、スライドを置くだけでよい。見た目を整える作業を求めない。
2. **主役は、スライドと人。** 画面に残すのは、スライド、人、集まりの名前、押すところだけにする。飾りを足さない。
3. **その場を、先に見せる。** 件数、説明、操作より先に、スライドと人を見せる。
4. **1 本は静かに、集まると賑やかに。** 部品は同じで、密度だけを変える。
5. **読ませる前に、見せる。** 説明の文を足す前に、見れば分かる形にできないかを考える。

迷ったら引く。足して直そうとしない。

## かたちで、何か分かる

| かたち | 表すもの |
| --- | --- |
| 四角(16:9、角は直角) | スライド |
| 丸 | 人 |
| 大きなことば | 集まり、コミュニティ |
| 横長の丸 | 押すところ、書くところ |
| 角の丸い枠(18px) | 開いて、上に重なるもの(メニュー、確認) |
| 四角の紙 | 貼った付箋([スライドに付箋を貼って、あとで読み返す](docs/features/f48-sticky-notes.md) の F48-AC160)。まっすぐに置く |
| 右下の角を折った白い紙 | これから貼る付箋(F48-AC107)。付箋のしるしも、同じ形にする。折れた角は、いつも右下 |

- 1 つのまとまりの中で、四角と丸を混ぜて並べない。一覧は、スライドだけ、人だけ、ことばだけで作る。
- 点線の四角は、まだそこにないスライド(アップロードの枠、作者だけが見られるスライド)を表す。
- 直角の四角を、スライドとその場所と、貼った付箋のほかに使わない。

## 書体

- 見出し、名前、ボタン、項目の名前は、英数字を Outfit、日本語を LINE Seed JP にする。太さは、20px 以上の見出しが 800、それより小さい字が 700。小さい字を 800 にすると、画数の多い漢字がつぶれる。
- 文章(説明、記事、規約、ヘルプ、入力した文字、補足)は、端末の書体にする。
- 書体は、使う字だけを抜き出して、自分のサーバーから配る。外部から読み込まない。重さの上限と配り方は [新しい見た目への移行](docs/dev/redesign.md#書体の配信) にある。
- 英語の画面は Outfit だけで組める。日本語の名前が出るところだけ LINE Seed JP になる。
- 日本語の見出しは、文節で折り返す(`word-break: auto-phrase`)。Chromium では効き、WebKit と Firefox では効かなかった(2026-12-25)。効かないところでは、文字の単位で折り返すままにする。
- 文字を薄くして弱めるのは、補足(`note`)と、切り替えの選んでいないほうだけにする。
- 長い文章の幅は 40 文字前後(`max-width: 40em`)に収める。

| 名前 | 大きさ / 太さ | 使うところ |
| --- | --- | --- |
| 集まりの名前 | 並びの幅いっぱい / 800 | ポスターと、集まりのページの見出し |
| `large` | 30〜54px / 800 | 画面の題、トップの節の見出し |
| `medium` | 26〜40px / 800 | スライドの題(広い画面でないとき、スライドのページでは 21px) |
| `small` | 20〜27px / 800 | 節の見出し、確認の問い |
| `label` | 17px / 700(小さいものは 15px) | ボタン、名前、項目の名前 |
| `body` | 17px(幅 760px 以下は 16px) / 400 | 文章 |
| `note` | 15px / 400 | 日時、補足 |

15px より小さい字(12〜13px)は、スライドのページの、しるしの下の言葉(「共有」)と、作者だけに出る帯にだけ使う。スライドから場所を取らないためである。

## 色

**サイトの色は、黒、白、灰(`ink-soft`)、赤(`danger`)だけ。** 黄(`on`)は、フォロー中、「入」の切り替え、「公開する」のボタンにだけ使う。青(`focus`)は、キーボードのフォーカスの輪郭にだけ使う。状態は色だけで伝えず、言葉を添える。

**ほかの色は、スライドのものである。** スライドは、次の 12 組から 1 つを持つ([スライドの色を選ぶ](docs/features/f52-slide-colours.md))。1 つ目が作者の丸、2 つ目が読む人の丸の色になる。

| 名前(日本語 / 英語) | 作者の丸 | 読む人の丸 | 丸の上の文字 |
| --- | --- | --- | --- |
| レモンソーダ / Lemon soda | `#ffd23c` | `#45c8f2` | 黒 / 黒 |
| さくらもち / Sakura mochi | `#ff8fbe` | `#7ccf5a` | 黒 / 黒 |
| みかん / Mikan | `#ff8f2b` | `#ffd23c` | 黒 / 黒 |
| クリームソーダ / Cream soda | `#2fc27e` | `#ffe9a8` | 黒 / 黒 |
| ぶどう / Grape | `#a07bff` | `#a9dc3f` | 黒 / 黒 |
| いちごミルク / Strawberry milk | `#ff5a6e` | `#ffc4d4` | 黒 / 黒 |
| チョコミント / Choco mint | `#6fe3c4` | `#4a2c24` | 黒 / 白 |
| ラムネ / Ramune | `#5b8cff` | `#bfeaff` | 黒 / 黒 |
| くろごま / Black sesame | `#35353b` | `#cfcfd4` | 白 / 黒 |
| ほうじ茶 / Hojicha | `#ab8262` | `#ecdfcc` | 黒 / 黒 |
| 抹茶 / Matcha | `#8aa35e` | `#e8e5cf` | 黒 / 黒 |
| ブルーベリー / Blueberry | `#4b5b88` | `#d2d8e8` | 白 / 黒 |

- 一覧では、マウスを重ねている表紙と、フォーカスしている表紙だけに色を出す。全部に色を付けると、うるさくなる。
- 組は、公開の前から付いている。スライドの管理の一覧のしるしだけは、作者だけが見られる間、灰にする。公開すると、そのスライドの色になる。

**付箋は、色を選ばない。** 読む人の丸の上では白い紙、白い地の上(スマホの「付箋」)では丸の色の紙にする。見返して残すものには、読む人の丸の色のマーカーを、文字の後ろに引く(丸の色の紙の上では白)。スライドの 2 つの色のほかに、色を増やさない([スライドに付箋を貼って、あとで読み返す](docs/features/f48-sticky-notes.md) の F48-AC160、F48-AC161)。

## ロゴ

2026-12-24 に決めた([#1563](https://github.com/piconic-ai/slide/issues/1563))。向かい合う 2 つの丸の間に、だれも描いていないスライドが見える。名前は Outfit で、m どうしが手をつなぎ、e がかしぐ。

- 形を変えない。色は、まわりの文字と同じ 1 色だけにする。
- まわりに、間のスライドの高さと同じだけの余白を空ける。例外は、見つからないときのページだけである。しるしを画面いっぱいに置き、端で切り、間のスライドに言葉を書く([URL を渡して読んでもらう](docs/features/f03-sharing.md) の F03-AC261)。
- 幅 160px より小さくするときは、名前を外して、しるしだけにする。幅 760px 以下のヘッダーでは、メンテナンスの画面を除いて、いつもしるしだけにする([URL を渡して読んでもらう](docs/features/f03-sharing.md) の F03-AC276)。
- 画面では `src/site/logo.ts` を使う。タブと、端末のホーム画面のアイコンは `SiteIcons`、サービスの共有画像は `public/share-image.png` にある。

## 並べ方

- どの画面も、ロゴの左端にそろえて始める。画面の中央に細い列を作らない(見つからないときのページのポスターは除く)。左右の余白は 30px、幅 760px 以下は 18px。
- 内容の幅は、最大 1400px。文章の列は 720px、入力の列は 600px まで。
- 区切りは、余白で作る。設定の 1 つのページのように、節が続く画面だけ、節の間に 2.5px の黒い線を引く。変えられるものが 1 行ずつ並ぶ画面(スライドの編集、スマホの設定)は、上に 2.5px の黒い線、行の間に 1px の灰色の線を引く。
- 押すところと書くところの線は 2.5px の黒。スライドの縁は、内側に重ねる 1.5px の透過 12% の黒で、`border` にしない。影は使わない。
- 押せる範囲は 44px 四方以上にする。例外は、文章の中のリンクと、ポスターの表紙(幅の狭い画面では 66×37px ほどになる。見出しから進む集まりのページで、大きく並ぶ)だけである。
- スライドのページは、ロゴと同じ形にする。左上の丸、スライド、右下の丸が、斜めに並ぶ。広い画面でないときは、スライドを、見えている範囲のまんなかに置く。余白の px を選ばず、この形から決める([URL を渡して読んでもらう](docs/features/f03-sharing.md) の F03-AC281)。
- 「広い画面」は、幅 761px 以上で、縦長で幅 1099px 以下の画面と、高さ 480px 以下の画面を除いたものをいう。
- 幅 320px で、横にはみ出さず、言葉が途中で切れない。日本語と英語の両方で確かめる。

### 一覧

スライドの一覧は、表紙と、その下に話した人の名前だけを並べる。1 列の枚数は次のとおり。

| 画面 | 枚数 |
| --- | --- |
| 広い画面で、幅 1680px 以上 | 5 |
| 広い画面で、幅 1100px 以上 | 4 |
| 広い画面で、それより狭い | 3 |
| 広い画面でない | 2 |
| 幅 600px 以下 | 1(トップの「あたらしいスライド」だけは 2) |

表紙がないときと、読めないときは、同じ大きさの白い面に題名を出す。

### ポスター

- 名前は、表紙の並びの幅に合わせた大きさの 1 行にする。上限は、いちばん新しいポスターと集まりのページで、画面の高さの 25% と 260px の小さいほう。半分の幅のポスターで 110px。
- 下限は、並びの幅が 620px 以上で 34px、それより狭いと 26px。下限より小さくしないと入らない名前は、下限の大きさで折り返す。
- 表紙の間は 6px。列の数は、スライドの数と、並びの幅で決まる。幅 380px 未満の画面では、3 列を超えない。

| スライドの数 | 幅いっぱい(画面の幅 1100px 以上) | 幅いっぱい(761〜1099px) | 半分の幅 | 画面の幅 760px 以下 |
| --- | --- | --- | --- | --- |
| 1〜2 | 2 | 2 | 2 | 2 |
| 3 | 3 | 3 | 3 | 2 |
| 4〜8 | 4 | 4 | 4 | 3 |
| 9〜15 | 6 | 5 | 5 | 4 |
| 16〜30 | 8 | 6 | 6 | 4 |
| 31 以上 | 10 | 8 | 6 | 4 |

- スライドが 1 本だけのとき(スライドのページの「ほかの発表」など)は、表紙を 2 列の左に置き、右は空ける。
- 半分の幅のポスターが奇数のとき、最後の 1 つは左に置き、右は空ける。

## 部品

部品は `components/ui/` に置き、画面はそれを使って作る。新しく作る画面と、移行した画面には、`<button>` や `<input>` を直接書かない。移行していない画面を直すついでに、部品へ置き換えない(置き換えは [#1022](https://github.com/piconic-ai/slide/issues/1022) で行う)。

**足すときは、BarefootJS の registry([ui.barefootjs.dev](https://ui.barefootjs.dev))から始める。** `bf search <言葉>` で探し、`bf add <部品>` で取り込み、この文書の見た目に直す。取り込んだあとは slide のコードで、registry の更新は追わない。registry にないものだけを、自分で書く。手順は [新しい見た目への移行](docs/dev/redesign.md#registry-の部品を取り込む) にある。

| 見本帳の名前 | registry の部品 | 使うところ |
| --- | --- | --- |
| ボタン | `button` | 黒は、その画面でいちばんしてほしいこと 1 つだけ。白は、ほかのこと。赤は、取り消せないこと。高さは 52px、一覧の中などは 44px。スライドのページの「付箋」だけは、画面の右下に浮く、黒い丸のボタンにし、中はしるしだけ(34px)にする |
| 入力 | `field`、`label`、`input`、`textarea`、`native-select`、`input-group`、`input-otp` | 項目の名前は欄の上、補足は欄の下。誤りは、赤い線と、直し方を書いた赤い文で示す |
| えらぶ | `switch`、`checkbox`、`radio-group`、`toggle-group` | すぐ効く「入・切」は `switch`、送る前の同意は `checkbox`、少ない選択肢は `toggle-group` |
| メニュー | `dropdown-menu` | 項目は 44px。取り消せないものは赤い文字で最後に置く |
| 確かめる | `dialog`、`alert-dialog` | 問いを見出しにする。中身はネイティブの `<dialog>` で作る |
| 知らせる | `toast`、`alert` | 終わったことは、下に出て消える黒い帯。続いている状態は、消えない帯 |
| 言葉を添える | `tooltip` | しるしだけのボタンに、ふれたときに出る黒い帯。何をするかと、同じことをするキー。待たせずに出す。指で操作する端末では出ないので、出なくても困らないところにだけ使う |
| 一覧の行 | `item`、`badge` | 表紙、題、日付、状態、操作の順 |
| 切り替え | `tabs` | 選んでいるものに、4px の下線 |
| 人 | `avatar` | 顔(なければ頭文字)と名前。フォローは「+」 |
| 進みぐあい | `progress`、`slider` | 分かるときは棒で、分からないときは言葉で |
| なにもないとき | `empty` | 何もないことと、次にできることを 1 つ |
| しるし | `icon` | 28px の枠に、2.6px の丸い線。塗らない |
| スライド | なし(自分で書く) | 表紙、題だけ、下書きの 3 つの見え方 |
| ポスター | なし(自分で書く) | 集まりの名前と、全員のスライド |
| アップロード | なし(registry の部品を組み合わせる。[file-upload の例](https://ui.barefootjs.dev/components/file-upload)を参考にする) | 点線の枠、矢印、「または」、ボタン |

入力や申し込みのように、利用者が何かをする画面では、よく知られた形と、ふつうの言葉を使う。たとえや、変わった名前を持ち込まない。

## 動き

- 動きは、押したことへの返事として使う。勝手に動かし続けない。例外は 2 つある。1 つは、スライドのページが開いた瞬間の 1 回だけで、丸とスライドがロゴの形から始まる([URL を渡して読んでもらう](docs/features/f03-sharing.md) の F03-AC286)。もう 1 つは、表紙を待つあいだである。灰色のロゴの図形が脈打ち、届いたスライドから、色が付いて手前に来る([URL を渡して読んでもらう](docs/features/f03-sharing.md) の F03-AC260。動かし方は `src/site/cover-wait.css`、速さは `src/site/cover-landing.ts`)。
- はねる動き(丸が出る)は 0.34 秒、はねない動き(スライドが動く)は 0.23 秒。ばねの曲線を使い、押してから止まるまでを 0.5 秒以内にする。
- 一覧とスライドの行き来は、[一覧とスライドを、動きで行き来する](docs/features/f53-slide-transitions.md) に従う。
- ふれたスライドを、大きくしたり動かしたりしない。角から丸がふたつ出るだけにする。
- スマホのスライドのページは、スライドと題名だけで始まる。その下は、読み進めると現れる([URL を渡して読んでもらう](docs/features/f03-sharing.md) の F03-AC285)。
- `prefers-reduced-motion: reduce` では、動かさない。

## 画面ごとの仕様

| 画面 | 仕様 |
| --- | --- |
| トップ | [トップを、集まりのポスターから始める](docs/features/f44-home-timeline.md) の F44-AC37 から |
| アップロード | [スライドを、ドロップして置く](docs/features/f22-browser-drop.md) の F22-AC55 から |
| スライドのページ | [URL を渡して読んでもらう](docs/features/f03-sharing.md) の F03-AC268 から |
| 集まりのページ | [同じリンクでスライドが集まる](docs/features/f45-link-gathering.md) の F45-AC52 から |
| プロフィール | [気になる人を、フォローする](docs/features/f21-follow.md) の F21-AC70 から |
| コミュニティ | [コミュニティをつくる](docs/features/f30-communities.md) の F30-AC97 から |
| お知らせ | [知りたい出来事が、お知らせに届く](docs/features/f20-notifications.md) の F20-AC22 |
| スライドのページの付箋 | [スライドに付箋を貼って、あとで読み返す](docs/features/f48-sticky-notes.md) の F48-AC101 から |
| アクティビティ | [自分がしたことを、日ごとに振り返る](docs/features/f54-activity.md) |
| スライドの管理 | [URL を渡して読んでもらう](docs/features/f03-sharing.md) の F03-AC252 |
| 設定 | [URL を渡して読んでもらう](docs/features/f03-sharing.md) の F03-AC253 から |
| スライドの編集 | [URL を渡して読んでもらう](docs/features/f03-sharing.md) の F03-AC256 から |

ほかの画面(ログイン、ヘルプ、規約)は、部品と並べ方だけをこの文書に合わせる。並びを変えるときは、作る前にラフを依頼者に見せる。

## しないこと

- スライドのまわりに、スライドと人としるしのほかのものを置く。
- 意味のない色、影、グラデーション、背景の模様を足す。
- 押してほしいことを、たくさんのスライドの中に紛れ込ませる。
- 数(本数、フォロワー、閲覧)を、大きく見せる。
- ほかの会社やサービスのしるしに似せる。

## まだ決めていないこと

- 暗い画面(ダークテーマ)。決まるまで、明るい画面だけを出す。
- 運営だけが見る画面の見た目。部品だけをそろえ、並びは変えない。
