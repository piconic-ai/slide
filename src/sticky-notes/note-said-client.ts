/** What came of the last thing that a reader did with a note. */
export type NoteSaid = 'copied' | 'copyFailed' | 'changeError'

const SAID = 'note-said'
/** How long it stands at the foot of the page. */
const FOR_MS = 4000

/**
 * Has it said at the foot of the page, as what is over is everywhere (DESIGN.md), and not
 * in the note, where it looks like a part of the memo. Null: it holds no more.
 */
export const say = (what: NoteSaid | null) =>
  window.dispatchEvent(new CustomEvent(SAID, { detail: what }))

/** Shows what is said, each for a while. */
export function hearSaid(show: (what: NoteSaid | null) => void) {
  let timer: number | undefined
  const heard = (event: Event) => {
    const { detail } = event as CustomEvent<NoteSaid | null>
    window.clearTimeout(timer)
    show(detail)
    if (detail) timer = window.setTimeout(() => show(null), FOR_MS)
  }
  window.addEventListener(SAID, heard)
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener(SAID, heard)
  }
}
