import type { SlideColours } from '../../src/decks/slide-colours'
import type { Look } from './deck-html'
import type { EventName } from './gatherings'
import type { Handle } from './people'

export type SampleSlide = Readonly<{
  slug: string
  by: Handle
  title: string
  line: string
  lang?: 'en'
  colour?: SlideColours
  /** Hours since it was published; null for one that only its author sees. */
  hours: number | null
  events?: readonly EventName[]
  /** Pages of other slides that its last page links to. */
  quotes?: readonly (readonly [slug: string, page: number])[]
  look: Look
  pages: readonly string[]
}>

const bars = (heights: readonly number[], width: number) =>
  heights
    .map(
      (height, index) =>
        `<rect x="${index * width * 1.5}" y="${50 - height / 2}" width="${width}" height="${height}" rx="${width / 2}"/>`,
    )
    .join('')

const keycaps = [0, 1, 2]
  .flatMap((row) =>
    [0, 1, 2, 3, 4].map(
      (column) =>
        `<rect x="${column * 21 + row * 4}" y="${row * 21}" width="18" height="18" rx="4" fill="${row === 1 && column === 3 ? '#e0663f' : '#fffaf2'}" stroke="#3a2b1f" stroke-width="1.6"/>`,
    ),
  )
  .join('')

/** The newest first within an author; the order of a list is the service's own. */
export const SLIDES: readonly SampleSlide[] = [
  {
    slug: 'first-talk',
    by: 'yuzu',
    title: 'はじめての登壇で、話したこと',
    line: '人前で話すのが苦手なまま、5 分だけ話した記録です。',
    colour: 'sakura-mochi',
    hours: 3,
    events: ['night-12'],
    quotes: [['meetup-notes', 3]],
    look: { ground: '#ffd9b8', ink: '#1a1a1a' },
    pages: [
      '<h1>はじめての<br>登壇で、<br>話したこと</h1><svg viewBox="0 0 100 90"><path d="M50 4c26 0 46 15 46 34S76 72 50 72c-5 0-10-.6-14-1.600L16 86l4-22C10 58 4 49 4 38 4 19 24 4 50 4z" fill="#fff"/><g fill="#1a1a1a"><circle cx="30" cy="38" r="5"/><circle cx="50" cy="38" r="5"/><circle cx="70" cy="38" r="5"/></g></svg>',
      '<h2>準備したのは、3 つだけ</h2><ol><li>話すことを、1 つに決める</li><li>1 枚目を、声に出して読む</li><li>早く寝る</li></ol>',
      '<h1>1 枚目を、<br>声に出して読む</h1>',
      '<h1>声は、<br>ふるえていい</h1>',
      '<h1>また、話したい</h1>',
    ],
  },
  {
    slug: 'colour-space',
    by: 'yuzu',
    title: '5 分で分かる色空間',
    line: '同じ赤が、画面によって違って見える理由です。',
    colour: 'ramune',
    hours: 30,
    events: ['night-12'],
    look: {
      ground:
        'linear-gradient(115deg,#ff6b6b,#ffb13d 22%,#ffe95c 40%,#63d68f 60%,#4db8ff 80%,#9a7bff)',
      ink: '#111',
      css: '.row{display:flex;gap:2cqw}.row i{flex:1;height:30cqh;border-radius:2cqw}',
    },
    pages: [
      '<h1>5 分で分かる<br>色空間</h1>',
      '<h2>色空間は、ものさし</h2><p>同じ「赤」でも、ものさしが違えば、違う赤です。</p>',
      '<h2>明るさがそろわない</h2><div class="row"><i style="background:hsl(60 100% 50%)"></i><i style="background:hsl(120 100% 50%)"></i><i style="background:hsl(240 100% 50%)"></i></div>',
      '<h2>明るさをそろえる</h2><div class="row"><i style="background:oklch(75% .15 100)"></i><i style="background:oklch(75% .15 150)"></i><i style="background:oklch(75% .15 260)"></i></div>',
    ],
  },
  {
    slug: 'haiku-regex',
    by: 'yuzu',
    title: '正規表現で、俳句を探す',
    line: '日記の中に、五七五がどれだけかくれているか。',
    colour: 'matcha',
    hours: 54,
    events: ['night-11'],
    look: {
      ground: '#dfeccb',
      ink: '#1f3a1a',
      css: '.tate{writing-mode:vertical-rl;justify-self:center}',
    },
    pages: [
      '<h1 class="tate">正規表現で、<br>俳句を探す</h1>',
      '<h2><code>/^.{5}.{7}.{5}$/u</code></h2><p>まずは、文字の数だけで探してみる。</p>',
      '<h2>「っ」も 1 拍、<br>「きゃ」も 1 拍</h2>',
      '<h2 class="tate">終電の<br>あとのホームに<br>月ひとつ</h2>',
      '<h1>1 年で、<br>23 句あった</h1>',
    ],
  },
  {
    slug: 'next-talk',
    by: 'yuzu',
    title: 'つぎに話したいこと',
    line: 'まだ、自分だけが見られる下書きです。',
    hours: null,
    look: { ground: '#fff', ink: '#333' },
    pages: ['<h1>つぎに<br>話したいこと</h1>', '<h2>まだ、決めていない</h2>'],
  },
  {
    slug: 'crossing',
    by: 'mio',
    title: '踏切の待ち時間を、測りつづけた話',
    line: '家の前の踏切を、90 日のあいだ測りました。',
    colour: 'lemon-soda',
    hours: 76,
    events: ['night-12'],
    look: {
      ground: '#ffd400',
      ink: '#111',
      css: 'section::before,section::after{content:"";position:absolute;left:-100cqw;right:-100cqw;height:9cqh;background:repeating-linear-gradient(-45deg,#111 0 5cqh,#ffd400 5cqh 10cqh)}section::before{top:0}section::after{bottom:0}.bars{display:flex;align-items:end;gap:1.5cqw;height:36cqh}.bars i{flex:1;background:#111}',
    },
    pages: [
      '<h1>踏切の<br>待ち時間を、<br>測りつづけた話</h1>',
      '<h2>いちばん長くて、<br>8 分 40 秒</h2>',
      '<h2>朝の 8 時が、山</h2><div class="bars"><i style="height:20%"></i><i style="height:45%"></i><i style="height:100%"></i><i style="height:62%"></i><i style="height:30%"></i><i style="height:38%"></i><i style="height:74%"></i></div>',
      '<h1>遠回りが、<br>早い日もある</h1>',
    ],
  },
  {
    slug: 'keyboard',
    by: 'mio',
    title: '自作キーボード、3 台目',
    line: '1 台目と 2 台目で、分かったこと。',
    colour: 'hojicha',
    hours: 101,
    events: ['night-12', 'make-3'],
    look: {
      ground: '#efe2d0',
      ink: '#3a2b1f',
      css: 'svg{height:42cqh}',
    },
    pages: [
      `<h1>自作<br>キーボード、<br>3 台目</h1><svg viewBox="-2 -2 116 66">${keycaps}</svg>`,
      '<h2>1 台目は、音が大きい</h2><p>夜に打つと、となりの部屋が起きる。</p>',
      '<h2>2 台目は、キーが足りない</h2><p>数字を打つたびに、ゆびが迷う。</p>',
      '<h1>3 台目で、<br>やっと話せる</h1>',
    ],
  },
  {
    slug: 'one-bit',
    by: 'rin',
    title: '1 bit の音楽',
    line: '鳴るか、鳴らないか。それだけで和音を作ります。',
    colour: 'cream-soda',
    hours: 126,
    events: ['night-11'],
    quotes: [['colour-space', 2]],
    look: {
      ground: '#0c0f0d',
      ink: '#7dffa0',
      css: 'svg{left:8cqw;right:auto;bottom:10cqh;height:22cqh}',
    },
    pages: [
      '<h1>1 bit の音楽</h1><svg viewBox="0 0 340 40"><path d="M0 36h20V4h30v32h12V4h50v32h24V4h16v32h40V4h34v32h14V4h46v32h54" fill="none" stroke="#7dffa0" stroke-width="5"/></svg>',
      '<h2>鳴るか、鳴らないか</h2><p>あいだの大きさは、作れない。</p>',
      '<h2>速く切り替えると、<br>和音に聞こえる</h2>',
      '<h1>耳が、<br>だまされる</h1>',
    ],
  },
  {
    slug: 'radio',
    by: 'rin',
    title: '深夜ラジオを、文字起こしして検索する',
    line: 'あの話、いつ聞いたんだっけ。',
    colour: 'grape',
    hours: 171,
    events: ['night-11'],
    look: {
      ground: '#1d1750',
      ink: '#fff',
      css: 'svg{left:8cqw;right:auto;bottom:8cqh;height:22cqh;fill:#ffb3e6}h1{font-size:7.4cqw;margin-bottom:18cqh}',
    },
    pages: [
      `<h1>深夜ラジオを、<br>文字起こしして検索する</h1><svg viewBox="0 0 330 100">${bars([20, 46, 80, 34, 62, 96, 50, 28, 70, 88, 40, 60, 24, 76, 52, 30, 90, 44, 66, 26, 48, 18], 10)}</svg>`,
      '<h2>「あの話、<br>いつ聞いたんだっけ」</h2>',
      '<h2>2 年分で、<br>410 時間</h2>',
      '<h1>笑い声も、<br>検索できる</h1>',
    ],
  },
  {
    slug: 'needle',
    by: 'haru',
    title: 'レコードの針音をシミュレートする',
    line: 'プチプチという音を、計算で作ります。',
    colour: 'black-sesame',
    hours: 22,
    events: ['night-12'],
    quotes: [['one-bit', 1]],
    look: {
      ground: '#e6e0d6',
      ink: '#161616',
      css: 'svg{right:-22cqw;bottom:-14cqh;height:128cqh}h1{font-size:7cqw}',
    },
    pages: [
      '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#161616"/><g fill="none" stroke="#3d3d3d" stroke-width=".6"><circle cx="50" cy="50" r="42"/><circle cx="50" cy="50" r="37"/><circle cx="50" cy="50" r="32"/><circle cx="50" cy="50" r="27"/></g><circle cx="50" cy="50" r="16" fill="#e0503a"/><circle cx="50" cy="50" r="2" fill="#e6e0d6"/></svg><h1>レコードの<br>針音を<br>シミュレート<br>する</h1>',
      '<h2>音の正体は、ほこり</h2><p>みぞに入ったほこりを、針がはじく。</p>',
      '<h2>でたらめに鳴らすと、<br>うそっぽい</h2>',
      '<h1>回転に<br>合わせる</h1>',
    ],
  },
  {
    slug: 'tiny-tools',
    by: 'haru',
    title: 'Tiny tools I keep',
    line: 'Small scripts that have stayed with me for ten years.',
    lang: 'en',
    colour: 'blueberry',
    hours: 210,
    look: { ground: '#2f5bea', ink: '#fff' },
    pages: [
      '<h1>Tiny tools<br>I keep</h1>',
      '<h2>A tool should do one thing</h2><p>If I have to read its manual, it is too big.</p>',
      '<h2>I give each one<br>a short name</h2>',
      '<h1>Throw away<br>the rest</h1>',
    ],
  },
  {
    slug: 'cat-collar',
    by: 'sora',
    title: '猫の首輪に、加速度センサー',
    line: '寝ている時間を測ってみたら、16 時間でした。',
    colour: 'mikan',
    hours: 49,
    events: ['night-12', 'make-3'],
    look: { ground: '#ff9142', ink: '#1a1a1a' },
    pages: [
      '<h1>猫の首輪に、<br>加速度<br>センサー</h1><svg viewBox="0 0 100 90"><path d="M12 44 16 8l22 16h24L84 8l4 36c0 24-16 40-38 40S12 68 12 44z" fill="#1a1a1a"/><g fill="#ffe27a"><circle cx="35" cy="48" r="7"/><circle cx="65" cy="48" r="7"/></g><path d="M50 60v6m-7 3c3 3 11 3 14 0" stroke="#ff9142" stroke-width="3" fill="none" stroke-linecap="round"/></svg>',
      '<h2>首輪の重さは、12 g まで</h2><p>いやがったら、すぐに外す。</p>',
      '<h2>寝ている時間は、<br>1 日に 16 時間</h2>',
      '<h1>走るのは、<br>朝の 4 時</h1>',
    ],
  },
  {
    slug: 'meetup-notes',
    by: 'nagi',
    title: '勉強会の運営メモ',
    line: '20 人の会を、1 人で開くための覚え書きです。',
    colour: 'choco-mint',
    hours: 290,
    look: {
      ground: '#d5f2e6',
      ink: '#0f3d33',
      css: 'ul{list-style:"☐ "}',
    },
    pages: [
      '<h1>勉強会の<br>運営メモ</h1>',
      '<h2>前の日まで</h2><ul><li>話す人に、順番を伝える</li><li>会場の電源を数える</li></ul>',
      '<h2>当日</h2><ul><li>最初に来た人に、手伝いを頼む</li><li>5 分で、1 回ベルを鳴らす</li></ul>',
      '<h1>つかれたら、<br>休む</h1>',
    ],
  },
  {
    slug: 'offline',
    by: 'nagi',
    title: '電波がないときのスライド',
    line: '地下の会場で、あわてないために。',
    hours: 350,
    look: { ground: '#c3d3de', ink: '#1f2f3d' },
    pages: [
      '<h1>電波がない<br>ときの<br>スライド</h1><svg viewBox="0 0 100 90"><g fill="none" stroke="#1f2f3d" stroke-width="7" stroke-linecap="round"><path d="M10 34c24-22 56-22 80 0M26 52c14-13 34-13 48 0M50 72h.1"/><path d="M14 80 86 8" stroke="#e0503a"/></g></svg>',
      '<h2>会場は、地下 2 階だった</h2>',
      '<h2>一度開いたスライドは、<br>手もとに残る</h2>',
    ],
  },
  {
    slug: 'quoting',
    by: 'nagi',
    title: '引用のしかた',
    line: 'ほかの人のページを、自分のスライドの中で見せます。',
    colour: 'strawberry-milk',
    hours: 420,
    quotes: [['first-talk', 4]],
    look: {
      ground: '#ffdde8',
      ink: '#7a1f3d',
      css: 'section:first-child h1::before{content:"「";color:#ff7ba6}section:first-child h1::after{content:"」";color:#ff7ba6}',
    },
    pages: [
      '<h1>引用のしかた</h1>',
      '<h2>だれの言葉かを、<br>はじめに書く</h2>',
      '<h2>元のページへ、<br>戻れるようにする</h2>',
    ],
  },
]
