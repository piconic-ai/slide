/** The slides pass on the key for a note, which is the viewer's (F48-AC148). */
export const NOTE_KEY_MESSAGE = 'slide:note-key'

/**
 * The pure part of that. Like GESTURE_SOURCE it is the text of functions that take
 * everything they use as arguments, so that the page script holds it inline and the
 * tests run the same text. The viewer has the first one as `asksForNote` in
 * src/sticky-notes/note-key.ts, for the key that is pressed outside the slides.
 */
export const NOTE_KEY_SOURCE = `
  const asksForNote = (event) =>
    !event.altKey && !event.ctrlKey && !event.metaKey && !event.repeat && !event.isComposing &&
    (/^[ -~]$/.test(event.key) ? event.key.toLowerCase() === 'm' : event.code === 'KeyM')

  // Whether what is typed there is text. An element as { tag, editable }.
  const isWrittenIn = (element) =>
    element.editable || ['input', 'textarea', 'select'].includes(element.tag)
`
