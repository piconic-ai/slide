import { inOwnWords } from './translated-image'

/**
 * Has a cover name the slides in their own words, where it names them in the language of
 * a reader, and tells whether it did. Nothing is written otherwise: a browser loads a
 * picture anew that is only named again.
 */
export function nameOwnWords(image: HTMLImageElement) {
  let isOther = false
  for (const name of ['srcset', 'src'] as const) {
    const sources = image.getAttribute(name) ?? ''
    const own = inOwnWords(sources)
    if (own === sources) continue
    image.setAttribute(name, own)
    isOther = true
  }
  return isOther
}
