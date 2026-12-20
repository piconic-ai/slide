import { routeOf } from '@/zero/shared'
import { normalizedUrlOf } from '../links/normalize'
import { externalHttpUrl } from './external-talk-input'

/** The comparison key identifies a listing; only its stored source is ever opened. */
export function externalDocumentPath(source: string) {
  // The normalized URL already owns its escaping and query.
  return (
    routeOf('GET /view') +
    '/' +
    normalizedUrlOf(source).slice('https://'.length)
  )
}

export function externalDocumentKey(rest: string) {
  if (!rest || /^[/?#\\]/u.test(rest) || rest.includes('\\')) return null
  const url = externalHttpUrl('https://' + rest)
  return url && 'https://' + rest
}
