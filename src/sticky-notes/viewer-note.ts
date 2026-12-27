import { routeOf } from '@/zero/shared'
import type { Memo } from './end-card'
import { parseSharePath } from '../share/path'

export function reportedPage(path: string | undefined) {
  const share = parseSharePath(path ?? '')
  if (share.kind === 'deck') return 1
  return share.kind === 'page' ? share.page : null
}

export const stickyLoginHref = (slide: string) =>
  routeOf('GET /my/sticky-notes/new', { query: { slide } })

/** The page an address names, for a reader who lands before the frame reports. */
export function addressPage(pathname: string) {
  const share = parseSharePath(pathname)
  return share.kind === 'page' ? share.page : null
}

export function createMemoBody(
  body: Memo & { page: number | null },
  key?: string,
) {
  return key ? { key, note: body.note, color: body.color } : body
}

export function viewerNotesUrl(endpoint: string, key?: string) {
  return key ? endpoint + '?key=' + encodeURIComponent(key) : endpoint
}
