import { asksForNote } from './note-key'

/** What the slides say for the key (see NOTE_KEY_MESSAGE in src/pages/note-key.ts, which the test keeps in step). */
const NOTE_KEY_TYPE = 'slide:note-key'

/** Where a key is a part of what one writes, or is for what is open over the page. */
const ELSEWHERE =
  'input, textarea, select, [contenteditable], dialog, [popover], details[open]'

/**
 * Whether the button is there to be pressed. The stylesheet hides it further down on the
 * page and in vertical reading, and slides in full screen lie over it.
 */
const isInSight = (button: HTMLElement) =>
  !document.fullscreenElement &&
  getComputedStyle(button).visibility === 'visible'

/**
 * Hears the key that does what the button of the note does (F48-AC148): on the page,
 * and in its slides, which have the keyboard most of the time and pass the key on where
 * they have no use for it.
 */
export function hearNoteKey(
  button: HTMLElement,
  frame: HTMLIFrameElement | null,
  bring: () => void,
) {
  const act = () => {
    if (isInSight(button)) bring()
  }
  let due: number | undefined
  const pressed = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !asksForNote(event)) return
    if (event.target instanceof Element && event.target.closest(ELSEWHERE))
      return
    // Once the key is over, or it would be the first letter of the memo.
    due = window.setTimeout(act)
  }
  const passed = ({ source, origin, data }: MessageEvent) => {
    if (!frame || source !== frame.contentWindow) return
    if (origin !== new URL(frame.dataset.origin ?? frame.src).origin) return
    if (data?.type !== NOTE_KEY_TYPE) return
    // Slides may say so at any time. It counts for a reader who is in them, and has just
    // done something.
    if (document.activeElement !== frame) return
    if (navigator.userActivation?.isActive !== false) act()
  }
  document.addEventListener('keydown', pressed)
  window.addEventListener('message', passed)
  return () => {
    window.clearTimeout(due)
    document.removeEventListener('keydown', pressed)
    window.removeEventListener('message', passed)
  }
}
