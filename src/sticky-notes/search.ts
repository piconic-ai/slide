import type { ListNote } from './list'

export const MAX_SEARCH_CHARS = 100
/** What was typed to search for, without the ends of it that say nothing. */
export const searchedWords = (typed: string | undefined) =>
  [...(typed ?? '').trim()].slice(0, MAX_SEARCH_CHARS).join('').trimEnd()

/** Whether a note, or what the list says of its slide, has the words in it. */
export function noteSays(words: string) {
  const sought = words.toLowerCase()
  const matches = (text: string) => text.toLowerCase().includes(sought)
  // A handle is shown with its "@", so a word may carry it.
  const handle = (text: string) =>
    text !== '' && matches(text.replace(/^(?!@)/, '@'))
  return ({ note, slide, look }: ListNote) =>
    matches(note) ||
    (slide.kind !== 'hidden' &&
      (matches(slide.title) ||
        // As the list names who spoke, which is more than their handle.
        (look.kind === 'open' && matches(look.slide.under?.name ?? '')) ||
        handle(slide.author) ||
        ('handle' in slide && handle(slide.handle))))
}
