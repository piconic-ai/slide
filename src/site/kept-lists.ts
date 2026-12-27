import { routeOf } from '@/zero/shared'

/**
 * Whether a page is a list of public slides, which the browser may keep while its
 * reader looks at one of them, for them to come back to as they left it, signed in
 * or not (F53-AC12). Any other page of theirs, with their address or their drafts,
 * is to be asked for again.
 */
export const mayBeKept = (path: string) =>
  path === routeOf('GET /') || path.startsWith(`${routeOf('GET /link')}/`)

/**
 * What an answer that brings a cookie of its reader says of being kept. No shared
 * cache may do so, even where the route meant it to for a year (a versioned
 * picture). A page that asks its reader's browser alone, and each time, to ask
 * again says so already, and may still be shown again as it was left (F53-AC12).
 * An HTML page keeps no-transform, so the edge still leaves its body alone.
 */
export function forOneReader(said: string | null) {
  const words = (said ?? '').split(',').map((word) => word.trim())
  if (words.includes('private') && words.includes('no-cache')) return said!
  return words.includes('no-transform')
    ? 'private, no-store, no-transform'
    : 'private, no-store'
}
