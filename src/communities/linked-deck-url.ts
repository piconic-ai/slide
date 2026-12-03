import { localSlideUrl } from './local-slide-url'
import { parseSharePath, sharePath } from '../share/path'

export function localDeckPath(url: string, origin: string | undefined) {
  const parsed = localSlideUrl(url, origin)
  if (!parsed) return null
  if (parsed.username || parsed.password) return { kind: 'invalid' } as const
  const path = parseSharePath(parsed.pathname)
  return path.kind === 'redirect' ? parseSharePath(path.path) : path
}

/** The same visible destination for a share URL, a numbered page, or an edition. */
export function localDeckIdentity(url: string, origin: string) {
  const path = localDeckPath(url, origin)
  return path?.kind === 'deck' || path?.kind === 'page'
    ? {
        handle: path.handle,
        slug: path.slug,
        page: path.kind === 'page' ? path.page : undefined,
        path: sharePath(path.handle, path.slug),
      }
    : null
}
