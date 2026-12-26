import { SET } from './springs'

/**
 * The name of a gathering on the page of an address: over the page of that
 * gathering, or on its poster on the top page.
 */
function nameOn(address: string, gathering: string) {
  const own = document.querySelector<HTMLElement>('.gathering > .poster-name')
  if (own) return address === gathering ? own : null
  const links = [
    ...document.querySelectorAll<HTMLAnchorElement>('.poster-name > a'),
  ]
  return links.find((link) => link.href === gathering)?.parentElement
}

/** Where a name begins, and how large its letters are, also while it is moving. */
function standing(name: HTMLElement) {
  const { left, top, width } = name.getBoundingClientRect()
  const letters = getComputedStyle(name.firstElementChild ?? name)
  const size = Number.parseFloat(letters.fontSize)
  return { left, top, size: (size * width) / name.offsetWidth }
}

/** The address of the page on screen, and of the one about to take its place. */
let here = location.href
let next = here
/** The gathering whose name both pages may have, and where it stands on the first. */
let shared: Readonly<{
  gathering: string
  from: ReturnType<typeof standing>
}> | null = null

/** The page of an address has come, and this one is still on screen. */
export function noteName(address: string) {
  next = address
  const isOnItsPage = document.querySelector('.gathering') !== null
  const gathering = isOnItsPage ? here : next
  const name = nameOn(here, gathering)
  shared = name ? { gathering, from: standing(name) } : null
}

/**
 * The page is there and not drawn yet. The name goes from where it stood on the
 * page before to its place on this one (F53-AC5); nothing else waits for it.
 */
export function moveName() {
  here = next
  const from = shared?.from
  const name = shared && nameOn(here, shared.gathering)
  shared = null
  // Where the browser cannot move it, it is simply there (F53-AC7).
  if (!from || !name || !('animate' in name)) return
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const to = standing(name)
  const start = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.size / to.size})`
  // Over the covers, and the one under the pointer comes forward itself.
  Object.assign(name.style, { position: 'relative', zIndex: '3' })
  const moving = name.animate(
    [
      { transformOrigin: '0 0', transform: start },
      { transformOrigin: '0 0', transform: 'none' },
    ],
    SET,
  )
  const rest = () => Object.assign(name.style, { position: '', zIndex: '' })
  void moving.finished.then(rest, rest)
}
