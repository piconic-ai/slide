import { parseSharePath } from '../share/path'
import { createStickyNoteSchema } from './note'

export function reportedPage(path: string | undefined) {
  const share = parseSharePath(path ?? '')
  if (share.kind === 'deck') return 1
  return share.kind === 'page' ? share.page : null
}

export function stickyBody(note: unknown, color: unknown, page: number | null) {
  return createStickyNoteSchema.safeParse({ note, color, page })
}

export function stickyOutcome(status: number) {
  if (status === 401) return 'login'
  return status >= 200 && status < 300 ? 'saved' : 'error'
}

export const stickyLoginHref = (slide: string) =>
  '/sticky-notes/new?slide=' + encodeURIComponent(slide)
