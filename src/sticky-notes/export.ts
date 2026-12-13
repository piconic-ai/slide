import { copyUrl, type ListNote } from './list'

export type UpdatedListNote = ListNote & { updatedAt: number }

export function exportedSlide(origin: string, row: ListNote) {
  const { slide } = row
  if (slide.kind === 'hidden')
    return { readable: false, url: null, title: null, author: null } as const
  const author = 'deckId' in row ? '@' + slide.author : slide.author
  const credits = { title: slide.title, author }
  if (slide.kind === 'gone')
    return { ...credits, readable: false, url: null } as const
  return {
    ...credits,
    readable: true,
    url: new URL(copyUrl(row, slide), origin).href,
  } as const
}
