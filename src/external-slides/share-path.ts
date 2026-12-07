import { externalDocumentKey } from '../communities/external-document'
import { normalizedUrlOf } from '../links/normalize'
import { handleSchema } from '../share/handle'
import { parseSourceUrl } from './registration'

/** What follows `/@handle/` in the share URL of an external slide. */
export const externalShareSuffix = (normalized: string) =>
  normalized.slice('https://'.length)

export const externalSharePath = (handle: string, normalized: string) =>
  `/@${handle}/${externalShareSuffix(normalized)}`

/** The source owns the query, including any parameter named lang. */
export function parseExternalSharePath(pathname: string, search: string) {
  const match = /^\/(?:@|%40)([a-z0-9-]+)\/(.+)$/iu.exec(pathname)
  if (!match) return null
  const handle = handleSchema.safeParse(match[1]!.toLowerCase())
  if (!handle.success) return null
  const suffix = match[2]! + search
  const scheme = /^https?:\/{1,2}/iu.exec(suffix)
  const bare = scheme ? suffix.slice(scheme[0].length) : suffix
  const exact = externalDocumentKey(bare)
  if (!exact) return null
  const source = scheme ? scheme[0].split(':')[0] + '://' + bare : exact
  const parsed = parseSourceUrl(source)
  if (!parsed.ok) return null
  const normalized = normalizedUrlOf(parsed.url.href)
  return {
    handle: handle.data,
    exact: scheme ? normalized : exact,
    normalized,
  }
}
