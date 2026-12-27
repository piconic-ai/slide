import type { ListNote } from './list'

export const MAX_SEARCH_CHARS = 100
/** What was typed to search for, without the ends of it that say nothing. */
export const searchedWords = (typed: string | undefined) =>
  [...(typed ?? '').trim()].slice(0, MAX_SEARCH_CHARS).join('').trimEnd()

/** Whether a note, or what the list says of its slide, has the words in it. */
export function noteSays(words: string) {
  const sought = words.toLowerCase()
  const matches = (text: string) => text.toLowerCase().includes(sought)
  return (row: ListNote) => {
    const { note, slide, look } = row
    if (matches(note)) return true
    if (slide.kind === 'hidden') return false
    return (
      matches(slide.title) ||
      // As the list names who spoke, which is more than their handle.
      (look.kind === 'open' && matches(look.slide.under?.name ?? '')) ||
      // A handle is shown with its "@", so a word may carry it. Of slides on
      // another site it is what a community wrote, or has its "@" already.
      matches(('deckId' in row ? '@' : '') + slide.author) ||
      ('handle' in slide && matches('@' + slide.handle))
    )
  }
}
