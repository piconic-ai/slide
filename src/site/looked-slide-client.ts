import { lookedAt } from './looked-slide'

const SLIDES = ':is(.slide-list, .poster-slides) .slide'

/**
 * A finger hovers over nothing. Where there is no mouse, the one cover that the
 * reader looks at shows the colours of its slide, and passes them on as they read.
 * Returns what looks again, for a page that has come without being read on.
 */
export function mountLookedSlide() {
  const touched = matchMedia('(hover: none)')
  let looked: Element | null = null
  let waits = false

  function look() {
    waits = false
    const slides = touched.matches ? [...document.querySelectorAll(SLIDES)] : []
    const height = innerHeight
    const above = scrollY
    const below = document.documentElement.scrollHeight - height - above
    const at = lookedAt(
      slides.map((slide) => {
        // Its cover, and not the name over it.
        const { top, bottom, left, right } =
          slide.firstElementChild!.getBoundingClientRect()
        return { top, bottom, left, right }
      }),
      // That of the page: a phone may see more or less than it at the moment.
      { width: document.documentElement.clientWidth, height, above, below },
    )
    const next = at === null ? null : slides[at]!
    if (next === looked) return
    looked?.removeAttribute('data-looked')
    next?.setAttribute('data-looked', '')
    looked = next
  }
  function lookSoon() {
    if (waits) return
    waits = true
    requestAnimationFrame(look)
  }
  // Also a row that is moved sideways.
  window.addEventListener('scroll', lookSoon, { passive: true, capture: true })
  window.addEventListener('resize', lookSoon)
  touched.addEventListener('change', lookSoon)
  // A list that has grown.
  new ResizeObserver(lookSoon).observe(document.body)
  return lookSoon
}
