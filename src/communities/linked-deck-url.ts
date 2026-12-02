import { parseSharePath } from '../share/path'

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
