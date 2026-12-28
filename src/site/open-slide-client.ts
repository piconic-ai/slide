import { lettersOf } from '../share/opened-picture-write'
import {
  OPENED_SLIDE,
  PICTURE_HEIGHT,
  PICTURE_WIDTH,
  type OpenedSlide,
} from '../share/opened-slide'
import { putAway } from '../sticky-notes/notes-away-client'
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

/** The parts of the page of a slide that say where the slide and the discs are. */
const ROOM = `<div class="opening-veil"></div>
<div class="opening-room"><div class="page viewer"><div class="slide-page">
<div class="viewer-author"><span class="author-link"><span class="author-face"></span></span></div>
<div class="stage"><i class="opening-disc"></i><i class="opening-disc"></i><span class="slide-face"><span class="slide-title"></span></span></div>
</div></div></div>`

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
  over.innerHTML = ROOM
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
function dress({ face, over }: Opening) {
  if (over.querySelector('.stage canvas')) return
  const picture = pictureOf(face)
  if (picture) over.querySelector('.slide-face')!.appendChild(picture)
  // The letters of a title that nobody sees would be asked for all the same.
  over.querySelector('.slide-title')!.textContent = picture
    ? ''
    : face.textContent
}

/**
 * A picture for the page of the slide, no larger than it needs; null for one from
 * another origin, which a page can show but not read.
 */
function handedOver(picture: HTMLCanvasElement | null) {
  const size = { width: PICTURE_WIDTH, height: PICTURE_HEIGHT }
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
function handOver({ link, face, over }: Opening) {
  const opened: OpenedSlide = {
    path: new URL(link.href).pathname,
    title: face.textContent,
    picture: handedOver(over.querySelector('.stage canvas')),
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

/** What puts the slide where its cover is in the list; null if that is gone. */
function atCover({ face, stage }: Opening) {
  const cover = face.getBoundingClientRect()
  const slide = stage.getBoundingClientRect()
  if (cover.width === 0 || slide.width === 0) return null
  const scale = `${cover.width / slide.width}, ${cover.height / slide.height}`
  return `translate(${cover.left - slide.left}px, ${cover.top - slide.top}px) scale(${scale})`
}

/** How what a selector finds in the page over the list moves. */
type Move = readonly [string, Keyframe[], KeyframeAnimationOptions]
const PLAIN = '.opening-veil, .site-header'

const forth = (from: string): Move[] => [
  ['.stage', [{ transform: from }, { transform: 'none' }], SET],
  [
    '.opening-disc',
    POP.map((size) => ({ transform: `scale(${size})` })),
    { duration: POP_MS },
  ],
  [PLAIN, [{ opacity: 0 }, { opacity: 1 }], { duration: VEIL_MS }],
]

const back = (to: string): Move[] => [
  ['.stage', [{ transform: 'none' }, { transform: to }], SET],
  [
    '.opening-disc',
    [{ transform: 'none' }, { transform: 'scale(0)' }],
    { duration: 180, easing: 'ease-out' },
  ],
  // The list comes back while the cover still moves over it.
  [
    PLAIN,
    [{ opacity: 1 }, { opacity: 0 }],
    { duration: VEIL_MS, delay: SET.duration - 1.25 * VEIL_MS },
  ],
]

/** Moves all of it to its end, or until it is taken away. */
const play = ({ over }: Opening, moves: Move[]) =>
  Promise.allSettled(
    moves.flatMap(([selector, frames, timing]) =>
      [...over.querySelectorAll(selector)].map(
        (part) => part.animate(frames, { fill: 'both', ...timing }).finished,
      ),
    ),
  )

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
    opening.face.style.visibility = ''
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
    if (to !== null) await play(mine, back(to))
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
      mine.face.style.visibility = 'hidden'
      void play(mine, forth(from))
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
    const link = target?.closest<HTMLAnchorElement>('a[href]')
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

  // Before a cover is pressed: once the list is there, and as one comes to it.
  const near = ({ target }: Event) => {
    if ((target as Element | null)?.closest?.('a.slide')) void learnNoted()
  }
  setTimeout(() => {
    if (document.querySelector('a.slide')) void learnNoted()
  }, 500)
  window.addEventListener('pointerover', near, { passive: true })
  window.addEventListener('focusin', near)
  // From a day on which they were stuck, a cover leads to the notes (F54-AC5), in
  // another tab as well. The other button beside the main one opens a menu.
  const toNotes = ({ target, button }: MouseEvent) => {
    const link = (target as Element | null)?.closest?.('a.slide')
    if (button < 2 && link?.closest('[data-leads-to-notes]')) putAway(false)
  }
  window.addEventListener('click', toNotes, true)
  window.addEventListener('auxclick', toNotes, true)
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
