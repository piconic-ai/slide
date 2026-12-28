import { SET } from '../site/springs'

/** What moves now, for the next change to begin from where it is seen. */
let moving: Animation[] = []

/**
 * Makes a change that gives the slides another size, and moves them and their discs
 * there from where they were (F48-AC137). What stands under them goes along with their
 * lower edge. What the change brings is seen once they have made room for it.
 */
export function moveSlides(
  page: Element,
  change: () => void,
  brought: Element | null,
) {
  const parts = {
    slides: page.querySelector('.stage'),
    discs: page.querySelector('.slide-discs'),
    row: page.querySelector('.viewer-nav'),
    words: page.querySelector('.slide-words'),
  }
  const { slides, discs, row, words } = parts
  const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches
  // A frame that fills the window from where it stands would move with them.
  const isFull = page.querySelector('[data-pseudo-fullscreen]') !== null
  if (!slides || !discs || isCalm || isFull) return change()
  const from = slides.getBoundingClientRect()
  const rowFrom = row?.getBoundingClientRect().width
  for (const animation of moving) animation.cancel()
  change()
  const to = slides.getBoundingClientRect()
  moving = []
  // On a phone they go from side to side, notes or not. In a low window they keep
  // their size, and only make way.
  const isThere = from.width === to.width && from.left === to.left
  if (isThere || !to.width) return
  const scale = `scale(${from.width / to.width})`
  const shift = (side: 'left' | 'right', edge: 'top' | 'bottom') =>
    `translate(${from[side] - to[side]}px, ${from[edge] - to[edge]}px)`
  const move = (
    part: Element | null,
    first: Keyframe,
    last: Keyframe = { transform: 'none' },
    more?: KeyframeAnimationOptions,
  ) => {
    if (part) moving.push(part.animate([first, last], { ...SET, ...more }))
  }
  // Between two pixels the black of their frame would show at the sides. The sheet
  // that one writes on is out at once, and is seen from under them as they make way.
  const whole = { transformOrigin: '0 0', clipPath: 'inset(0 1px)', zIndex: 3 }
  move(
    slides,
    { transform: `${shift('left', 'top')} ${scale}`, ...whole },
    { transform: 'none', ...whole },
  )
  // Each has its centre on a corner of the slides.
  move(discs, { transform: `${shift('left', 'top')} ${scale}` }, undefined, {
    pseudoElement: '::before',
  })
  move(
    discs,
    { transform: `${shift('right', 'bottom')} ${scale}` },
    undefined,
    {
      pseudoElement: '::after',
    },
  )
  const under = shift('left', 'bottom')
  move(
    row,
    { transform: under, width: `${rowFrom}px` },
    { transform: 'none', width: `${row?.getBoundingClientRect().width}px` },
  )
  move(words, { transform: under })
  move(
    brought,
    { opacity: 0 },
    { opacity: 1 },
    { delay: 90, fill: 'backwards' },
  )
}
