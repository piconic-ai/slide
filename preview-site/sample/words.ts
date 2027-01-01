import type { StickyColor } from '../../src/sticky-notes/note-rules'
import type { Handle } from './people'

/** The words under a slide. A line with the address of a page shows that page. */
export const ARTICLES: readonly Readonly<{
  slug: string
  body: (origin: string) => string
}>[] = [
  {
    slug: 'first-talk',
    body: (origin) => `## 話すまで

手をあげたのは、となりの席の人が先にあげたからです。何を話すかは、決まっていませんでした。

${origin}/@yuzu/first-talk/2

前の日にしたのは、1 枚目を声に出して読むことだけでした。読んでみると、2 か所でつまりました。

1. つまった所を、短い言葉に直す
2. もう一度、声に出す
3. 寝る

## 話してみて

声はふるえました。それでも、終わったあとに「うちも同じ」と言われて、また話したくなりました。

${origin}/@yuzu/first-talk/5

同じ日に聞いた、針の音の話も好きでした。

${origin}/@haru/needle/3
`,
  },
  {
    slug: 'keyboard',
    body: () => `## 部品

- スイッチは、いちばん静かなもの
- キーキャップは、1 つだけ色を変えた

組み立てには、土曜日の午後を使いました。はんだづけは、ゆっくりやれば大丈夫です。
`,
  },
]

/** A slide that shows a page of another. */
export const CITATIONS: readonly Readonly<{
  from: string
  to: string
  page: number
}>[] = [
  { from: 'quoting', to: 'first-talk', page: 4 },
  { from: 'needle', to: 'one-bit', page: 1 },
  { from: 'one-bit', to: 'colour-space', page: 2 },
  { from: 'first-talk', to: 'meetup-notes', page: 3 },
]

export const FOLLOWS: readonly (readonly [who: Handle, whom: Handle])[] = [
  ['yuzu', 'rin'],
  ['yuzu', 'mio'],
  ['rin', 'yuzu'],
  ['nagi', 'yuzu'],
]

/** What the signed-in author wrote on slides: [slide, page, colour, hours ago, words]. */
export const NOTES: readonly (readonly [
  slug: string,
  page: number,
  color: StickyColor,
  hours: number,
  words: string,
])[] = [
  ['cat-collar', 2, 'yellow', 2, '12 g は、500 円玉 2 枚より軽い'],
  ['cat-collar', 3, 'green', 2, 'うちの猫も、測ってみたい'],
  ['needle', 2, 'yellow', 5, 'ほこりだったのか！'],
  ['crossing', 3, 'orange', 27, '8 時に家を出ない'],
  [
    'one-bit',
    3,
    'yellow',
    28,
    '動画で音を聞きたい。つぎの会で、りんさんに頼む',
  ],
  ['keyboard', 4, 'navy', 75, 'キーキャップの色、まねする'],
  ['first-talk', 4, 'red', 98, 'この 1 枚が、いちばん反応があった'],
]
