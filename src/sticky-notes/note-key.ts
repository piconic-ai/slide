/**
 * Whether a key asks for a note: M, for memo, in either case (F48-AC148). A keyboard of
 * another script, or one that an input method has taken, gives no letter of ours: there
 * the key is told by its place. The page script of the slides does the same
 * (NOTE_KEY_SOURCE in src/pages/note-key.ts), and the test keeps both in step.
 */
export function asksForNote(
  event: Pick<
    KeyboardEvent,
    'key' | 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'repeat' | 'isComposing'
  >,
) {
  const { key, code } = event
  if (event.altKey || event.ctrlKey || event.metaKey) return false
  if (event.repeat || event.isComposing) return false
  return /^[ -~]$/.test(key) ? key.toLowerCase() === 'm' : code === 'KeyM'
}
