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
  if (status === 403) return 'forbidden'
  return status >= 200 && status < 300 ? 'saved' : 'error'
}

export const stickyLoginHref = (slide: string) =>
  '/sticky-notes/new?slide=' + encodeURIComponent(slide)

/** The page an address names, for a reader who lands before the frame reports. */
export function addressPage(pathname: string) {
  const share = parseSharePath(pathname)
  return share.kind === 'page' ? share.page : null
}

/** Whether a refused request body failed on the memo, which retrying cannot fix. */
export const memoRefused = (body: ReturnType<typeof stickyBody>) =>
  !body.success && body.error.issues.some((issue) => issue.path[0] === 'note')
