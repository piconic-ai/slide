/** What was focused by hand, and has no ring (page-style.ts). */
const QUIET = 'data-quiet'

/** What is pressed. The ring of what one types in says also on a phone where the words go. */
const PRESSED = 'a, button, summary'

/**
 * The ring around what has the focus says where the keys go on from. Where a script, or a
 * dialog that opens, brings the focus to a button, Safari draws it after a press of a
 * finger or a mouse as well. So the page marks what gets the focus after such a press,
 * until a key is pressed or the focus goes on.
 */
export function mountQuietFocus() {
  let isByHand = false
  const on = <K extends keyof DocumentEventMap>(
    type: K,
    hear: (event: DocumentEventMap[K]) => void,
  ) => document.addEventListener(type, hear, { capture: true, passive: true })

  on('pointerdown', () => {
    isByHand = true
  })
  on('keydown', ({ key, metaKey, ctrlKey, altKey }) => {
    // Those of the browser and the system do not go on from there. Safari has the Tab key
    // go to links as well only together with the option key.
    if (metaKey || ctrlKey || (altKey && key !== 'Tab')) return
    isByHand = false
    document.activeElement?.removeAttribute(QUIET)
  })
  on('focusin', ({ target }) => {
    if (isByHand && target instanceof Element && target.matches(PRESSED))
      target.setAttribute(QUIET, '')
  })
  on('focusout', ({ target }) => {
    // It is still the one of the page while another window has the focus.
    if (target instanceof Element && target !== document.activeElement)
      target.removeAttribute(QUIET)
  })
  // Into the slides, or to a bar of the browser. One may come back from there by the keys,
  // and the page is not told of them.
  window.addEventListener('blur', () => {
    isByHand = false
  })
}
