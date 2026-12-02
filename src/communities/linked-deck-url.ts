import { parseSharePath, sharePath } from '../share/path'

export function localDeckPath(url: string, origin: string | undefined) {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.origin !== origin && parsed.origin !== 'https://slide.community')
    return null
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
