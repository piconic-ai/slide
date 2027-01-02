import { initialOf } from '../communities/logo'
import { lettersOf } from '../share/opened-picture-write'
import {
  FACE_SIDE,
  OPENED_SLIDE,
  PICTURE_HEIGHT,
  PICTURE_WIDTH,
  type OpenedSlide,
} from '../share/opened-slide'
import { parseSharePath } from '../share/path'
import { CURVE_STEPS } from '../share/slide-curve'
import {
  FULLSCREEN_MARK,
  NEXT_MARK,
  PREVIOUS_MARK,
  SHARE_MARK,
  STICKY_FOLD,
  STICKY_MARK,
  VERTICAL_MARK,
} from '../share/slide-marks'
import { viewerShareText } from '../share/viewer-share-text'
import type { Lang } from './i18n'
import { isNoted, learnNoted } from './noted-slides-client'
import { POP, POP_MS, SET } from './springs'

/**
 * A press on a slide of a list moves its cover to where the slide will be, on a
 * page drawn over the list with the stylesheet of the page of a slide, while the
 * browser follows the link (F53; docs/dev/redesign.md, "一覧とスライドの行き来").
 * The list under it is not touched, so the way back finds it as it was.
 *
 * Only `transform` and `opacity` move, by a curve or by keyframes: that is what
 * Safari goes on with while it leaves a page.
 */

const VEIL_MS = 90
/** The keys that would move the list under what is over it. */
const SCROLLING = [
  ' ',
  'ArrowDown',
  'ArrowUp',
  'End',
  'Home',
  'PageDown',
  'PageUp',
]
/**
 * After so long without the page of the slide, a press gives the list back. Only
 * Chromium tells a page that its reader stopped the browser from leaving it.
 */
const PATIENCE_MS = 3000

type Opening = {
  readonly link: HTMLAnchorElement
  /** The cover in the list, which is away meanwhile. */
  readonly face: HTMLElement
  readonly over: HTMLElement
  readonly stage: HTMLElement
  readonly since: number
  /** Before the browser follows the link, while it does, or on the way back. */
  way: 'drawn' | 'followed' | 'back'
}

const mark = (name: string, ...paths: readonly string[]) =>
  `<svg class="${name}" viewBox="0 0 28 28">${paths.map((d) => `<path d="${d}"/>`).join('')}</svg>`
const arrow = (path: string) =>
  `<button><svg viewBox="0 0 24 24"><path d="${path}"/></svg></button>`

/**
 * What the page of a slide begins with, by the names it has there, for the same styles
 * to lay it out (slide-page-frame.tsx): what is under the title comes with the page.
 */
const roomOf = (
  lang: Lang,
) => `<div class="opening-veil"></div><div class="opening-floor"></div>
<div class="opening-room" inert><div class="page viewer"><div class="slide-page">
<div class="slide-discs opening-discs"><i class="opening-disc"></i><i class="opening-disc"></i></div>
<div class="viewer-author"><span class="author-link"><span class="author-face"></span><span></span></span><span class="author-event"><span></span></span>
<div class="viewer-actions"><details class="action-menu share-menu"><summary class="button-primary share-trigger">${mark('share-mark', SHARE_MARK)}<span>${viewerShareText[lang].share}</span></summary></details><details class="action-menu more-menu"><summary class="button-icon"><span>⋯</span></summary></details></div></div>
<div class="stage"><span class="slide-face"><span class="slide-title"></span></span></div>
<div class="viewer-nav"><div class="viewer-page-controls">${arrow(PREVIOUS_MARK)}${arrow(NEXT_MARK)}<div class="viewer-seek-space"></div></div>
<div class="viewer-screens"><button class="button-secondary viewer-fullscreen-trigger">${mark('screen-mark', FULLSCREEN_MARK)}</button><button class="button-secondary viewer-vertical-trigger">${mark('screen-mark', VERTICAL_MARK)}</button></div></div>
<div class="viewer-note"><span class="button-secondary sticky-trigger">${mark('sticky-mark', STICKY_MARK, STICKY_FOLD)}</span></div>
<div class="slide-words"><div class="slide-curve">${'<i></i>'.repeat(CURVE_STEPS)}</div><div class="slide-head"><div class="viewer-title"><h1></h1></div></div></div>
</div></div></div>`

/**
 * The title in the words that its page begins with, as far as the list knows them: a
 * translation that is kept (F53-AC18), or those of the author (F53-AC19).
 */
const titleOf = (link: HTMLAnchorElement) =>
  link.dataset.translated ?? link.firstElementChild!.textContent

/**
 * The picture of the author as it is on a cover, where the list has it. It is drawn
 * as that of the slide is, for the page to have it before it could read a file.
 */
function faceOn(link: HTMLAnchorElement) {
  const face = link.querySelector<HTMLImageElement>(
    '.cover-author > img:not([hidden])',
  )
  if (!face?.naturalWidth) return []
  const size = { width: FACE_SIDE, height: FACE_SIDE }
  const picture = Object.assign(document.createElement('canvas'), size)
  const brush = picture.getContext('2d')
  if (!brush) return []
  brush.fillStyle = getComputedStyle(face.parentElement!).backgroundColor
  brush.fillRect(0, 0, FACE_SIDE, FACE_SIDE)
  brush.drawImage(face, 0, 0, FACE_SIDE, FACE_SIDE)
  return [picture]
}

/**
 * Says on it what the list knows of the slide, and takes away what its page will not
 * have (F53-AC21): one on another site turns its own pages, and one that a community
 * listed has nobody here to share it for.
 */
function tell(over: HTMLElement, link: HTMLAnchorElement) {
  const { pathname } = new URL(link.href)
  const isHere = ['deck', 'page'].includes(parseSharePath(pathname).kind)
  const isOfAuthor = pathname.startsWith('/@')
  const part = (selector: string) =>
    over.querySelector<HTMLElement>('.slide-page ' + selector)!
  const say = (selector: string, words: string | undefined) => {
    if (words === undefined) part(selector).remove()
    else part(selector + ' > span:last-child').textContent = words
  }
  const { speaker, event } = link.dataset
  const letter = link.querySelector<HTMLElement>('.cover-author')?.dataset
  // Somebody who chose no name is called by their handle, and known by its letter.
  const name = speaker ?? ''
  const isHandle = isOfAuthor && pathname.startsWith(`/${name}/`)
  part('.author-face').replaceChildren(
    letter?.initial ?? initialOf(isHandle ? name.slice(1) : name),
    ...faceOn(link),
  )
  say('.author-link', speaker)
  say('.author-event', event)
  if (!isHere) part('.viewer-nav').remove()
  if (!isOfAuthor) part('.viewer-actions').remove()
  part('.viewer-title > h1').textContent = titleOf(link)
}

/** The header as the page of a slide has it, to look at only. */
function headerCopy() {
  const copy = document.querySelector('.site-header')?.cloneNode(true)
  if (!(copy instanceof HTMLElement)) return null
  copy.querySelector('.to-upload')?.remove()
  // Without its menu open, and with nothing that a script would look for.
  for (const element of [copy, ...copy.querySelectorAll('*')])
    for (const name of element.getAttributeNames())
      if (name === 'id' || name === 'open' || name.startsWith('bf'))
        element.removeAttribute(name)
  copy.inert = true
  return copy
}

/** Lays the page out as it is now: the slides make room for the notes on them. */
const makeRoom = ({ link, over }: Pick<Opening, 'link' | 'over'>) =>
  over
    .querySelector('.slide-page')!
    .toggleAttribute('data-notes', isNoted(link.href))

/** As many pixels as a small cover has. */
const DRAWN = { width: 960, height: 540 }

/**
 * The picture of a slide as the list has it now, translated where it is so. It is
 * drawn, as a browser may ask the service again before it shows an address twice.
 */
function pictureOf(face: HTMLElement) {
  const shown = [
    ...face.querySelectorAll<HTMLImageElement>('img:not([data-preview-image])'),
  ]
    .reverse()
    .find(({ naturalWidth, hidden }) => naturalWidth > 0 && !hidden)
  if (!shown) return null
  const { width, height } = DRAWN
  const picture = Object.assign(document.createElement('canvas'), DRAWN)
  const brush = picture.getContext('2d')
  if (!brush) return null
  // What a picture leaves open shows the ground of the list.
  brush.fillStyle = getComputedStyle(face).backgroundColor
  brush.fillRect(0, 0, width, height)
  // As the list has it: it fills the face, and what is over is cut off.
  const { naturalWidth, naturalHeight } = shown
  const scale = Math.max(width / naturalWidth, height / naturalHeight)
  const [wide, high] = [naturalWidth * scale, naturalHeight * scale]
  brush.drawImage(shown, (width - wide) / 2, (height - high) / 2, wide, high)
  return picture
}

/** The page of the slide with its cover, or its title where there is none. */
function draw(link: HTMLAnchorElement): Opening | null {
  const face = link.firstElementChild
  if (!(face instanceof HTMLElement)) return null
  const over = document.createElement('div')
  over.className = 'opening'
  over.setAttribute('aria-hidden', 'true')
  // The page of a slide is higher than most windows. Where scrollbars take room
  // and a short list has none, that page is narrower than the list.
  if (document.documentElement.clientWidth === innerWidth)
    over.style.overflowY = 'scroll'
  // The list stays where the reader left it.
  over.addEventListener('wheel', (event) => event.preventDefault(), {
    passive: false,
  })
  over.dataset.colours = link.dataset.colours
  const lang = document.documentElement.lang === 'en' ? 'en' : 'ja'
  over.innerHTML = roomOf(lang)
  tell(over, link)
  const header = headerCopy()
  if (header) over.insertBefore(header, over.firstChild)
  const stage = over.querySelector<HTMLElement>('.stage')!
  const since = performance.now()
  const drawn: Opening = { link, face, over, stage, since, way: 'drawn' }
  makeRoom(drawn)
  dress(drawn)
  return drawn
}

/** Shows the slide as its cover once the list has it, by its title until then. */
function dress(opening: Opening) {
  const { link, face, over } = opening
  if (over.querySelector('.stage canvas')) return
  const picture = pictureOf(face)
  if (picture) over.querySelector('.slide-face')!.appendChild(picture)
  // The letters of a title that nobody sees would be asked for all the same.
  over.querySelector('.slide-title')!.textContent = picture ? '' : titleOf(link)
}

/**
 * A picture for the page of the slide, no larger than it needs; null for one from
 * another origin, which a page can show but not read.
 */
function handedOver(
  picture: HTMLCanvasElement | null,
  size: Readonly<{ width: number; height: number }>,
) {
  const small = Object.assign(document.createElement('canvas'), size)
  const brush = small.getContext('2d', { willReadFrequently: true })
  if (!picture || !brush) return null
  brush.drawImage(picture, 0, 0, size.width, size.height)
  try {
    return lettersOf(brush.getImageData(0, 0, size.width, size.height).data)
  } catch {
    return null
  }
}

/** Has the page of the slide show the same until the slides are there. */
function handOver(opening: Opening) {
  const { link, over } = opening
  const opened: OpenedSlide = {
    path: new URL(link.href).pathname,
    title: titleOf(link),
    picture: handedOver(over.querySelector('.stage canvas'), {
      width: PICTURE_WIDTH,
      height: PICTURE_HEIGHT,
    }),
    face: handedOver(over.querySelector('.author-face > canvas'), {
      width: FACE_SIDE,
      height: FACE_SIDE,
    }),
  }
  try {
    sessionStorage.setItem(OPENED_SLIDE, JSON.stringify(opened))
  } catch {
    // Without it the page begins as it does for everyone else.
  }
}

/** Takes that back: the slide may be opened another way later. */
function takeBack() {
  try {
    sessionStorage.removeItem(OPENED_SLIDE)
  } catch {
    // There was nothing to take back.
  }
}

const AUTHOR_FACE = '.author-face'
const AUTHOR_NAME = '.author-link > :last-child'

/** Where the cover of a slide is in the list, for what stands on its page. */
type AtCover = Readonly<{
  /** What puts the slide where its cover is. */
  slide: string
  /** How much of its discs looks out from behind the cover. */
  discs: number
  /**
   * What puts the face of the author, and their name, where the list has them; null
   * where it has none.
   */
  face: string | null
  name: string | null
}>

/** Where the first line of a text stands, whatever the room that it has. */
function firstLine(text: Element | null | undefined) {
  if (!text) return undefined
  const letters = document.createRange()
  letters.selectNodeContents(text)
  return letters.getClientRects()[0]
}

/** Where the face on the cover is, and the name beside it, as large on both. */
function atAuthor({ link, over }: Opening): Pick<AtCover, 'face' | 'name'> {
  const face = link.querySelector('.cover-author')
  const [from, to] = [face, over.querySelector(AUTHOR_FACE)].map((each) =>
    each?.getBoundingClientRect(),
  )
  if (!from?.width || !to?.width) return { face: null, name: null }
  const [listed, shown] = [
    link.querySelector('.cover-name') ??
      link.previousElementSibling?.querySelector('.slide-by'),
    over.querySelector(AUTHOR_NAME),
  ].map(firstLine)
  return {
    face: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`,
    name:
      listed && shown
        ? `translate(${listed.left - shown.left}px, ${listed.top - shown.top}px)`
        : null,
  }
}

/** Where the cover is now; null if it is gone. */
function atCover(opening: Opening): AtCover | null {
  const { link, face, stage, over } = opening
  const cover = face.getBoundingClientRect()
  const slide = stage.getBoundingClientRect()
  if (cover.width === 0 || slide.width === 0) return null
  const wide = cover.width / slide.width
  const disc = over.querySelector<HTMLElement>('.opening-disc')!.offsetWidth
  const out = getComputedStyle(link, '::before')
  return {
    slide: `translate(${cover.left - slide.left}px, ${cover.top - slide.top}px) scale(${wide}, ${cover.height / slide.height})`,
    discs: (parseFloat(out.width) * parseFloat(out.scale)) / (disc * wide) || 0,
    ...atAuthor(opening),
  }
}

/** How what a selector finds in the page over the list moves. */
type Move = readonly [string, Keyframe[], KeyframeAnimationOptions]
const PLAIN = '.opening-veil, .site-header'
/** The slide, over all that stands around it, and its discs, under that. */
const SLIDE = '.stage, .opening-discs'
/** What stands around the slide, but for what comes with it. */
const WORDS =
  '.author-event, .viewer-actions, .viewer-nav, .viewer-note, .slide-words'

/**
 * The first frame of a list that is shown again is a late one. SET would be as good as
 * over in it, so the way back starts slower.
 */
const BACK = { ...SET, easing: 'cubic-bezier(0.35, 0, 0.2, 1)' }

/** From where the list has it, or else out of nothing. */
const comes = (selector: string, from: string | null): Move =>
  from === null
    ? [selector, [{ opacity: 0 }, { opacity: 1 }], { duration: VEIL_MS }]
    : [selector, [{ transform: from }, { transform: 'none' }], SET]
const goes = (selector: string, to: string | null): Move =>
  to === null
    ? [selector, [{ opacity: 1 }, { opacity: 0 }], { duration: VEIL_MS }]
    : [selector, [{ transform: 'none' }, { transform: to }], BACK]

const forth = (from: AtCover): Move[] => [
  comes(SLIDE, from.slide),
  // The author goes along on the corner of the slide (F53-AC23).
  comes(AUTHOR_FACE, from.face),
  comes(AUTHOR_NAME, from.name),
  [
    '.opening-disc',
    POP.map((part) => ({
      transform: `scale(${from.discs + (1 - from.discs) * part})`,
    })),
    { duration: POP_MS },
  ],
  // All that is known of it is there with the slide (F53-AC21).
  comes(`${PLAIN}, ${WORDS}`, null),
]

const back = (to: AtCover): Move[] => [
  goes(SLIDE, to.slide),
  goes(AUTHOR_FACE, to.face),
  goes(AUTHOR_NAME, to.name),
  [
    '.opening-disc',
    [{ transform: 'none' }, { transform: `scale(${to.discs})` }],
    BACK,
  ],
  goes(WORDS, null),
  // The list comes back while the cover still moves over it.
  [
    PLAIN,
    [{ opacity: 1 }, { opacity: 0 }],
    { duration: VEIL_MS, delay: BACK.duration - 1.25 * VEIL_MS },
  ],
]

const play = ({ over }: Opening, moves: Move[]) =>
  moves.flatMap(([selector, frames, timing]) =>
    [...over.querySelectorAll(selector)].map((part) =>
      part.animate(frames, { fill: 'both', ...timing }),
    ),
  )

/**
 * Asks for the letters of the title and of who spoke, in the face that the page of the
 * slide sets them in. The list has its titles hidden, or in a face of the device.
 */
function learnLetters(link: HTMLAnchorElement) {
  const face = getComputedStyle(link).getPropertyValue('--font-head')
  const { speaker = '', translated } = link.dataset
  void document.fonts.load(`800 20px ${face}`, translated ?? link.textContent)
  void document.fonts.load(`700 20px ${face}`, speaker)
}

/** The link that a press goes by: the title under a cover leads on as that cover does. */
const leading = (link: HTMLAnchorElement | null | undefined) =>
  (link?.matches('.citation-title') &&
    link.closest('li')?.querySelector<HTMLAnchorElement>('a.slide')) ||
  link

/** Whether a press asks for the page of the link here, and for nothing else. */
const follows = (event: MouseEvent, link: HTMLAnchorElement) =>
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) &&
  (link.target === '' || link.target === '_self')

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

export function mountOpenSlides() {
  // Without it a link does what it says, and nothing moves (F53-AC7).
  if (!('animate' in Element.prototype)) return
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  let opening: Opening | null = null
  /** The link whose press goes on to the browser. */
  let passing: HTMLAnchorElement | null = null

  /** The list as it was, at once. */
  function drop() {
    if (!opening) return
    opening.over.remove()
    opening.link.removeAttribute('data-away')
    opening = null
    takeBack()
  }

  /** Keeps the browser from going there after all, also when its page comes. */
  function halt() {
    if (opening?.way === 'followed') window.stop()
  }

  /** The list as it was, with the slide going back to its cover. */
  async function giveBack() {
    const mine = opening
    if (!mine || mine.way === 'back') return
    mine.way = 'back'
    // What is under it can be pressed from here on.
    mine.over.inert = true
    // The first note may have been stuck meanwhile, or the last one deleted.
    makeRoom(mine)
    dress(mine)
    // Where it moves to, also when it had not come to rest yet.
    for (const move of mine.over.getAnimations({ subtree: true })) move.cancel()
    const to = calm.matches ? null : atCover(mine)
    if (to !== null) {
      const moves = play(mine, back(to))
      // After a swipe Safari goes on to show its picture of the page as it was left, with
      // this over it, and draws nothing here for 0.4 seconds. The picture is gone by the
      // second frame: what moved before that would be over, and nobody would see it.
      for (const move of moves) move.pause()
      await nextFrame()
      await nextFrame()
      for (const move of moves) move.play()
      await Promise.allSettled(moves.map(({ finished }) => finished))
    }
    if (opening === mine) drop()
  }

  /** The reader wants the list after all. */
  function giveUp() {
    halt()
    void giveBack()
  }

  /** The reader wants something else. */
  function giveWay() {
    halt()
    drop()
  }

  /** What the press asked for, by the browser itself. */
  function follow(link: HTMLAnchorElement) {
    passing = link
    link.click()
    passing = null
  }

  async function open(link: HTMLAnchorElement) {
    const mine = draw(link)
    if (!mine) return follow(link)
    opening = mine
    document.body.appendChild(mine.over)
    const from = atCover(mine)
    if (from !== null) {
      link.setAttribute('data-away', '')
      play(mine, forth(from))
      // Safari draws no more once it leaves: let it begin before.
      await nextFrame()
      await nextFrame()
    }
    if (opening !== mine || mine.way === 'back') return
    mine.way = 'followed'
    follow(link)
    // The browser is asking for the page meanwhile.
    handOver(mine)
  }

  function pressed(event: MouseEvent) {
    const target = event.target as Element | null
    if (opening?.over.contains(target)) {
      if (performance.now() - opening.since > PATIENCE_MS) giveUp()
      return
    }
    const link = leading(target?.closest<HTMLAnchorElement>('a[href]'))
    if (!link || link === passing || !follows(event, link)) return
    // As Enter does when it is held down.
    const again = link === opening?.link && opening.way !== 'back'
    if (!again) {
      // By the keyboard, another one while the first is still on its way.
      giveWay()
      if (calm.matches || !link.matches('.slide')) return
      // Whatever a browser cannot draw, the link still leads there (F53-AC7).
      open(link).catch(() => {
        if (opening?.way !== 'followed') follow(link)
      })
    }
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  // Before a cover is pressed: once the list is there, and as one comes to it. A finger
  // comes to it a tenth of a second before it has pressed.
  const near = ({ target }: Event) => {
    const link = (target as Element | null)?.closest?.<HTMLAnchorElement>(
      'a.slide',
    )
    if (!link) return
    void learnNoted()
    learnLetters(link)
  }
  setTimeout(() => {
    if (document.querySelector('a.slide')) void learnNoted()
  }, 500)
  window.addEventListener('pointerover', near, { passive: true })
  window.addEventListener('focusin', near)
  window.addEventListener('click', pressed, true)
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') return giveUp()
    if (opening && opening.way !== 'back' && SCROLLING.includes(event.key))
      event.preventDefault()
  })
  const { navigation } = window as { navigation?: EventTarget }
  navigation?.addEventListener('navigateerror', () => {
    // Unless it only leaves for another slide than it was about to.
    if (!passing) void giveBack()
  })
  // Another page takes the place of the list. Heard before the router, which
  // asks for that page.
  window.addEventListener('popstate', giveWay, true)
  // The reader is back, and the browser kept the page as they left it.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void giveBack()
  })
}
