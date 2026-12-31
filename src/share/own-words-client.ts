import { inOwnWords } from './translated-image'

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
