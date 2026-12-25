// Shared by the mocks only; the site does not load it. It fills in invented
// slides, sets the names of gatherings, and switches the language.
const root = document.documentElement
const isWide = () => innerWidth > 760

/** Columns of a poster, by the number of slides and the room it has (DESIGN.md, "ポスター"). */
function columns(count, half) {
  const step = [2, 3, 8, 15, 30].findIndex((most) => count <= most)
  const at = (table) => table[step < 0 ? 5 : step]
  if (!isWide()) return Math.min(at([2, 2, 3, 4, 4, 4]), innerWidth < 380 ? 3 : 4)
  if (half) return at([2, 3, 4, 5, 6, 6])
  return innerWidth < 1100 ? at([2, 3, 4, 5, 6, 8]) : at([2, 3, 4, 6, 8, 10])
}

/** The name of a gathering is as wide as its wall, between the two limits of DESIGN.md. */
function fit(name) {
  const room = name.clientWidth
  if (!room) return
  const half = Boolean(name.closest('.poster:not(:first-child)')) && isWide()
  const most = half ? 110 : Math.min(innerHeight * 0.25, 260)
  const least = room < 620 ? 26 : 34
  const probe = document.createElement('span')
  probe.textContent = name.textContent
  probe.style.cssText =
    'position:absolute;visibility:hidden;white-space:nowrap;font-size:100px;letter-spacing:-0.012em'
  name.append(probe)
  const size = Math.min((room / probe.offsetWidth) * 99.3, most)
  probe.remove()
  name.classList.toggle('long', size < least)
  name.style.setProperty('--fit', `${Math.max(size, least)}px`)
}

function layout() {
  for (const wall of document.querySelectorAll('.wall')) {
    const half = Boolean(wall.closest('.poster:not(:first-child)'))
    wall.style.setProperty('--columns', columns(wall.children.length, half))
  }
  document.querySelectorAll('.fit').forEach(fit)
}

const ink = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 140 ? '#000' : '#fff'
}
const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** One slide of a list or a wall. */
function slide([title, by, background], withName) {
  const [c1, c2] = pairOf(title)
  const size = Math.min(
    10.5,
    Math.sqrt(2150 / [...title].reduce((n, c) => n + (c < 'Ā' ? 0.58 : 1), 0)),
  )
  return `<li><a class="slide" href="slide.html" title="${escapeHtml(title)}" style="--c1:${c1};--c2:${c2};--bg:${background};--fg:${ink(background)}">
    <span class="cover"><b style="font-size:${size.toFixed(1)}cqw">${escapeHtml(title)}</b></span>
    ${withName ? `<span class="by">${escapeHtml(by)}</span>` : ''}
  </a></li>`
}

const PAIRS = [
  ['#ffd23c', '#45c8f2'],
  ['#ff8fbe', '#7ccf5a'],
  ['#ff8f2b', '#ffd23c'],
  ['#2fc27e', '#ffe9a8'],
  ['#a07bff', '#a9dc3f'],
  ['#ff5a6e', '#ffc4d4'],
  ['#6fe3c4', '#4a2c24'],
  ['#5b8cff', '#bfeaff'],
  ['#35353b', '#cfcfd4'],
  ['#ab8262', '#ecdfcc'],
  ['#8aa35e', '#e8e5cf'],
  ['#4b5b88', '#d2d8e8'],
]

/** The pair of a slide: the one its author chose, or else always the same one (F52-AC3). */
const CHOSEN = { 'はじめての登壇で、話したこと': 1, 'うちのカレーを、式にする': 9 }
const pairOf = (title) =>
  PAIRS[CHOSEN[title] ?? [...title].reduce((n, c) => n + c.codePointAt(0), 0) % PAIRS.length]

/** Invented slides: title, speaker, colour. None of them is a real talk. */
const SAMPLES = {
  festival: [
    ['文化祭の行列を、なくしたい', 'りく', '#ffffff'],
    ['生物部の水槽を見守る', 'あおい', '#0f6f8f'],
    ['グラフで、絵を描く', 'そうた', '#ffffff'],
    ['ゲームを 1 本、最後までつくった', 'かい', '#1a1a2e'],
    ['学校の Wi-Fi 地図', 'めい', '#eef4ff'],
    ['合唱の音程を、見えるように', 'ゆい', '#fff6d6'],
    ['3D プリンターで校章', 'はると', '#303030'],
    ['電車の遅延を予想する', 'こうき', '#e6f6ee'],
    ['図書室の本、ぜんぶ数えた', 'ことね', '#ffffff'],
    ['プログラミング部、部員 2 人', 'しおん', '#ffd23c'],
    ['黒板アートの描き方', 'みお', '#23483a'],
    ['推しのペンライトを光らせる', 'のあ', '#0c0716'],
    ['天気図が、読めた', 'ゆうと', '#dff1fb'],
    ['制服のポケット問題', 'さき', '#f3f3f3'],
    ['バス停の時刻表を、アプリに', 'たいが', '#ff5a4d'],
    ['折り紙と展開図', 'つむぎ', '#ffffff'],
    ['方言で話すボット', 'まお', '#6fe3c4'],
    ['ロボコン、初戦で負けた', 'れん', '#161616'],
    ['星の動きを撮る', 'ひかり', '#060a1c'],
    ['暗号のしくみ', 'なおき', '#d6ff4f'],
    ['校内放送 2.0', 'かれん', '#ffffff'],
    ['はじめて人に見せたアプリ', 'いろは', '#ffffff'],
  ],
  night: [
    ['深夜ラジオを、文字起こしして検索する', 'ゆず', '#1b1440'],
    ['5 分で分かる色空間', 'nagi', '#ffffff'],
    ['自作キーボード、3 台目', 'たけ', '#e8e2d6'],
    ['レコードの針音をシミュレートする', 'mio', '#111111'],
    ['猫の首輪に、加速度センサー', 'こはる', '#ffd9b8'],
    ['踏切の待ち時間を、測りつづけた話', 'shun', '#ffffff'],
    ['正規表現で、俳句を探す', 'いずみ', '#f4efe2'],
    ['1 bit の音楽', 'oto', '#ffffff'],
    ['家の Wi-Fi が遅い理由', 'まる', '#0b6e4f'],
    ['ドット絵の、目の描き方', 'kuri', '#8fd3ff'],
    ['古着屋の地図をつくった', 'さな', '#f7f3ea'],
    ['CSS だけで、時計', 'rin', '#ffef5c'],
    ['本棚を JSON にする', 'なべ', '#282c34'],
    ['はじめての LT', 'ひなた', '#ff8fbe'],
  ],
  books: [
    ['第 4 章　余白', 'まり', '#ffffff'],
    ['見出しは、どれだけ大きくするか', 'けい', '#f1ede4'],
    ['わからなかったところを、話す', 'とも', '#ffffff'],
  ],
  berlin: [
    ['A synth made of lemons', 'Ada', '#ffe94d'],
    ['My plants have a status page', 'Jonas', '#103b2b'],
    ['Drawing with a pen plotter', 'Mei', '#ffffff'],
    ['Why my bike talks to me', 'Luis', '#2ec4ff'],
    ['24 hours, 1 font', 'Ines', '#f2efe9'],
    ['Maps of places that don’t exist', 'Noor', '#e9e2cf'],
    ['Undo is hard', 'Tomás', '#ffffff'],
    ['I taught a robot to wave', 'Kaya', '#7b5cff'],
    ['The smallest web server', 'Piotr', '#0b0b0b'],
    ['Sorting, but as knitting', 'Freya', '#c8372d'],
    ['What my cat searches for', 'Bea', '#ffb3c7'],
    ['One button', 'Sam', '#f4f4f4'],
  ],
  students: [
    ['How we got a skate ramp', 'Milo', '#111111'],
    ['Rockets, mostly down', 'Ella', '#14213d'],
    ['The canteen queue, solved', 'Omar', '#ffefe0'],
    ['My first pull request', 'Yuna', '#24292f'],
    ['Can bees count?', 'Rosa', '#ffc800'],
    ['A year of sky colours', 'Finn', '#ffffff'],
    ['90 days of sign language', 'Priya', '#ff5a6e'],
    ['We lost. Again.', 'Theo', '#161616'],
  ],
  alone: [
    ['自由研究: いちばん溶けにくい氷', 'みさき', '#d9f4ff'],
    ['はじめての OSS で、直した 1 文字', 'sora', '#0d1117'],
    ['駅の音で、地図をつくる', 'ハル', '#ffcf1a'],
    ['うちのカレーを、式にする', 'きょう', '#ffffff'],
    ['100 日、毎日ひとつ顔を描いた', 'mochi', '#ff9ecb'],
    ['小さな勉強会を、3 年つづけて', 'ふみ', '#f6f4ee'],
    ['サボテンに、毎日話しかけた', 'みどり', '#e9f7d9'],
  ],
  single: [
    ['Paper planes, measured', 'Nora', '#dff1fb'],
    ['Soup, version 12', 'Hugo', '#ff8f2b'],
    ['A map made of station sounds', 'Haru', '#ffcf1a'],
    ['One hundred faces', 'Mochi', '#ff9ecb'],
    ['Three years of a small meetup', 'Fumi', '#f6f4ee'],
  ],
  pair: [
    ['はじめての登壇で、話したこと', 'みさき', '#ffd9b8'],
    ['となりの席の人に、話しかける', 'sora', '#1a1a2e'],
  ],
}

function fill(box, key) {
  box.innerHTML = SAMPLES[key].map((sample) => slide(sample, !box.matches('.wall'))).join('')
}
for (const box of document.querySelectorAll('[data-slides]')) fill(box, box.dataset.slides)

// What data-en cannot hold: names for a screen reader, and the words inside an empty field.
const ENGLISH = {
  前のページ: 'Previous page',
  次のページ: 'Next page',
  ページ: 'Page',
  全画面: 'Full screen',
  メニュー: 'Menu',
  付箋のメニュー: 'Sticky note menu',
  メモ: 'Memo',
  付箋に自分だけのメモ: 'Write a private memo',
  閉じる: 'Close',
  言語: 'Language',
}
const names = ['aria-label', 'placeholder'].flatMap((name) =>
  [...document.querySelectorAll(`[${name}]`)].map((element) => {
    const japanese = element.getAttribute(name)
    const english = ENGLISH[japanese] ?? japanese.replace(/^(.+) をフォロー$/, 'Follow $1')
    return { element, name, ja: japanese, en: english }
  }),
)

const inJapanese = new Map()
function speak(language) {
  root.lang = language
  for (const element of document.querySelectorAll('[data-en]')) {
    if (!inJapanese.has(element)) inJapanese.set(element, element.innerHTML)
    if (language === 'en') element.textContent = element.dataset.en
    else element.innerHTML = inJapanese.get(element)
  }
  for (const { element, name, ...words } of names) element.setAttribute(name, words[language])
  document
    .querySelectorAll('.mock button')
    .forEach((button) => button.setAttribute('aria-pressed', button.value === language))
  layout()
  dispatchEvent(new Event('language'))
}

const strip = document.createElement('nav')
strip.className = 'mock'
strip.setAttribute('aria-label', 'モック')
strip.innerHTML =
  [
    ['parts', '見本帳'],
    ['top', 'トップ'],
    ['gathering', '集まり'],
    ['slide', 'スライド'],
    ['upload', 'アップロード'],
    ['manage', '管理'],
    ['settings', '設定'],
  ]
    .map(([file, name]) => `<a href="${file}.html">${name}</a>`)
    .join('') + '<button value="ja">日本語</button><button value="en">English</button>'
strip.addEventListener('click', (event) => {
  if (event.target.value) speak(event.target.value)
})
document.body.append(strip)

// A link to another mock keeps the language.
addEventListener(
  'click',
  (event) => {
    const link = event.target.closest('a[href*=".html"]')
    if (link) link.search = root.lang === 'en' ? 'lang=en' : ''
  },
  true,
)

addEventListener('resize', layout)
document.fonts.ready.then(layout)
speak(new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'ja')
