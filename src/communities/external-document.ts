import { normalizedUrlOf } from '../links/normalize'
import { externalHttpUrl } from './external-talk-input'

export const DOCUMENT_PREFIX = '/view/'

/** The comparison key identifies a listing; only its stored source is ever opened. */
export function externalDocumentPath(source: string) {
  return DOCUMENT_PREFIX + normalizedUrlOf(source).slice('https://'.length)
}

export function externalDocumentKey(rest: string) {
  if (!rest || /^[/?#\\]/u.test(rest) || rest.includes('\\')) return null
  const url = externalHttpUrl('https://' + rest)
  return url && 'https://' + rest
}
