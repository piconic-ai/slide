/** The viewer asks the slides for the text of the page they show. */
export const TEXT_REQUEST = 'slide:text-request'
/** The slides answer with the page and its sentences. */
export const TEXT_MESSAGE = 'slide:text'
/** The viewer hands the slides the translation of those sentences. */
export const TRANSLATION_MESSAGE = 'slide:translation'
/** The slides say the translation is on screen. */
export const TRANSLATED_MESSAGE = 'slide:translated'
/** The viewer asks the slides to show every page in its own language again. */
export const ORIGINAL_MESSAGE = 'slide:original'

/** Helpers of the page script that touch no DOM, as source to put into it. */
export const TRANSLATION_SOURCE = `
  const translationId = (value) =>
    typeof value === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(value) ? value : null

  const translatable = (text) => /\\p{L}/u.test(text)

  const SKIPPED = 'script,style,noscript,template,code,pre,kbd,samp,textarea,[translate="no"],.notranslate,aside.notes'

  const withEdges = (original, translated) =>
    original.match(/^\\s*/)[0] + translated.trim() + original.match(/\\s*$/)[0]

  const fittingTexts = (texts, count) => {
    if (!Array.isArray(texts) || texts.length !== count) return null
    for (const text of texts) {
      if (typeof text !== 'string') return null
    }
    return texts
  }
`
