import { inOwnWords } from './translated-image'
import { READING_TRANSLATION_SYNC_EVENT } from './viewer-translation-events'

/**
 * Has a cover name the slides in their own words, where it names them in the language of
 * a reader, and returns what brings that back. Null, and nothing is written, where it
 * does not: a browser loads a picture anew that is only named again.
 */
export function nameOwnWords(image: HTMLImageElement): (() => void) | null {
  const named = (['srcset', 'src'] as const).flatMap((name) => {
    const sources = image.getAttribute(name) ?? ''
    const own = inOwnWords(sources)
    return own === sources ? [] : [{ name, sources, own }]
  })
  if (!named.length) return null
  for (const { name, own } of named) image.setAttribute(name, own)
  return () => {
    // Another version of the slides may have come to the same place meanwhile.
    const still = named.filter(
      ({ name, own }) => image.getAttribute(name) === own,
    )
    if (!still.length) return
    for (const { name, sources } of still) image.setAttribute(name, sources)
    // The slides' own may not have come. A browser does not load what is hidden.
    image.hidden = false
  }
}

/**
 * Asks which words a page is to be in, which its switch tells if they are not those that
 * the page came with. A part that is at work only now has missed a press on the page as
 * it came (F50-AC303), so it asks once it would hear the answer, and before it asks for
 * any translation.
 */
export function askForWords(root: Element) {
  const page = root.querySelector(':scope > .page') ?? root
  page.dispatchEvent(
    new Event(READING_TRANSLATION_SYNC_EVENT, { bubbles: true }),
  )
}
