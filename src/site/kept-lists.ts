import { routeOf } from '@/zero/shared'

/**
 * Whether a page is a list of public slides, which the browser may keep while a
 * signed-in reader looks at one of them, for them to come back to as they left it
 * (F53-AC11). Any other page of theirs, with their address or their drafts, is to
 * be asked for again.
 */
export const mayBeKept = (path: string) =>
  path === routeOf('GET /') || path.startsWith(`${routeOf('GET /link')}/`)
