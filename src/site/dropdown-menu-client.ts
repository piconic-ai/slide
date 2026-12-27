// What a menu of components/ui/dropdown-menu does beside what a popover does by
// itself: it opens from its button, closes with Escape and a press outside, and
// stands over everything else.
import { menuPlace, nextItem } from './menu-place'

const itemsOf = (menu: HTMLElement) => [
  ...menu.querySelectorAll<HTMLElement>('[role="menuitem"]'),
]
const buttonOf = (menu: HTMLElement) =>
  document.querySelector<HTMLElement>(
    `[popovertarget="${CSS.escape(menu.id)}"]`,
  )

/** Items of 44px, and the line and the space around them (page-style.ts). */
const heightOf = (menu: HTMLElement) => itemsOf(menu).length * 44 + 17

function place(menu: HTMLElement) {
  const button = buttonOf(menu)
  if (!button) return
  const { clientWidth, clientHeight } = document.documentElement
  const at = menuPlace(button.getBoundingClientRect(), heightOf(menu), {
    width: clientWidth,
    height: clientHeight,
  })
  for (const side of ['top', 'right', 'bottom'] as const)
    menu.style[side] = side in at ? `${at[side as keyof typeof at]}px` : 'auto'
}

/** The button has the focus again, where nothing else took it meanwhile. */
function giveBack(menu: HTMLElement) {
  const { activeElement: held, body } = document
  if (held === null || held === body || menu.contains(held))
    buttonOf(menu)?.focus({ preventScroll: true })
}

export function mountDropdownMenu(menu: HTMLElement) {
  const follow = () => place(menu)
  menu.addEventListener('beforetoggle', (event) => {
    const opens = (event as ToggleEvent).newState === 'open'
    if (opens) place(menu)
    const change = opens ? 'addEventListener' : 'removeEventListener'
    // Of any part of the page, which tells nobody above it.
    window[change]('scroll', follow, { capture: true })
    window[change]('resize', follow)
  })
  menu.addEventListener('toggle', (event) => {
    if ((event as ToggleEvent).newState === 'open')
      itemsOf(menu)[0]?.focus({ preventScroll: true })
    else giveBack(menu)
  })
  menu.addEventListener('keydown', (event) => {
    // The button has the focus then, and the key goes on from there.
    if (event.key === 'Tab') return menu.hidePopover()
    const items = itemsOf(menu)
    const at = items.findIndex((item) => item === document.activeElement)
    const next = nextItem(event.key, at, items.length)
    if (next === null) return
    event.preventDefault()
    items[next]!.focus()
  })
}

/**
 * Closes the menu of a chosen item. The button has the focus before the choice is
 * carried out, which may take it on.
 */
export function closeMenuOf(item: Element) {
  const menu = item.closest<HTMLElement>('[role="menu"]')
  if (!menu) return
  menu.hidePopover()
  buttonOf(menu)?.focus({ preventScroll: true })
}
