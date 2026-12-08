import type { Memo } from './end-card'
import { parseSharePath } from '../share/path'

export function reportedPage(path: string | undefined) {
  const share = parseSharePath(path ?? '')
  if (share.kind === 'deck') return 1
  return share.kind === 'page' ? share.page : null
}

export const stickyLoginHref = (slide: string) =>
  '/my/sticky-notes/new?slide=' + encodeURIComponent(slide)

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

interface Box {
  left: number
  top: number
  width: number
  height: number
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max))

/** Where the note sits over the middle of the slide, kept inside the window. */
export function centerOver(
  stage: Box,
  note: { width: number; height: number },
  view: { width: number; height: number },
  margin = 16,
) {
  return {
    left: clamp(
      stage.left + (stage.width - note.width) / 2,
      margin,
      view.width - note.width - margin,
    ),
    top: clamp(
      stage.top + (stage.height - note.height) / 2,
      margin,
      view.height - note.height - margin,
    ),
  }
}

export function pageOfTotal(page: number | null, total: string | undefined) {
  if (page === null) return ''
  const count = Number(total)
  return total &&
    /^\d+$/.test(total) &&
    Number.isSafeInteger(count) &&
    count >= page &&
    count > 0
    ? page + '/' + count
    : String(page)
}

export function cornerOf(
  stage: Box,
  view: { width: number; height: number },
  label: { width: number; height: number },
  margin = 16,
) {
  return {
    right: clamp(
      view.width - stage.left - stage.width + margin,
      margin,
      view.width - label.width - margin,
    ),
    bottom: clamp(
      view.height - stage.top - stage.height + margin,
      margin,
      view.height - label.height - margin,
    ),
  }
}
