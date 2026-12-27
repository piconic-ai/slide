import { routeOf } from '@/zero/shared'

/**
 * Whether a page is a list of public slides, which the browser may keep while its
 * reader looks at one of them, for them to come back to as they left it, signed in
 * or not (F53-AC12). Any other page of theirs, with their address or their drafts,
 * is to be asked for again.
 */
export const mayBeKept = (path: string) =>
  path === routeOf('GET /') || path.startsWith(`${routeOf('GET /link')}/`)
