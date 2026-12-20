import { routeOf } from '@/zero/shared'
import { externalDocumentKey } from '../communities/external-document'
import { parseExternalSharePath } from '../external-slides/share-path'
import { stickyReturnPath } from './path'

/** External sources own their query. Only sign-in moves its marker into the fragment. */
export function externalStickyReturn(input: string) {
  const match = /[?&]sticky=new$/u.exec(input)
  if (!match || /[\\#\s]/u.test(input)) return null
  const path = input.slice(0, match.index)
  const base = 'https://slide.invalid'
  const url = URL.parse(path, base)
  if (
    !url ||
    url.origin !== base ||
    url.pathname + url.search !== path ||
    stickyReturnPath(path) !== input
  )
    return null
  const prefix = routeOf('GET /view') + '/'
  if (path.startsWith(prefix) && externalDocumentKey(path.slice(prefix.length)))
    return path
  return parseExternalSharePath(url.pathname, url.search) ? path : null
}
