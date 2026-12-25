import { routeOf } from '@/zero/shared'
import { AUTHORIZE_PATH } from '../mcp/oauth-metadata'
import { isStashPlace, stashLanding } from '../drops/stash'
import { newCommunityLanding } from '../communities/new-landing'
import { externalStickyReturn } from '../share/external-return'
import { returnToShare } from '../share/path'
import { NOTES_PATH } from '../sticky-notes/list'

/**
 * Where a sign-in lands. `top` and `upload` are the pages where a file picked
 * before signing in waits to be received; `drop` is the token of the press that
 * began this sign-in, given back so the page knows its own return. `agent` returns to the authorization
 * request an agent started, which waits in a cookie; see src/mcp.
 * `settings` is the settings, the community creation page can carry a group link,
 * the management page lists communities the person runs, a share path that slide or
 * profile, and anything else the list of the author's slides.
 */
export function landingOf(to: string | undefined, drop?: string): string {
  const external = to && externalStickyReturn(to)
  if (external) return external + '#sticky=new'
  if (isStashPlace(to)) return stashLanding(to, drop)
  if (to && /^\/reports\/external\/[1-9]\d{0,15}$/u.test(to)) return to
  if (to && /^\/reports\/authorship\/[a-z0-9-]{1,64}$/u.test(to)) return to
  if (to === NOTES_PATH) return to
  if (to === 'agent') return AUTHORIZE_PATH
  const community = newCommunityLanding(to)
  if (community !== null) return community
  if (to === routeOf('GET /my/communities')) return to
  return to === 'settings' ? routeOf('GET /settings') : returnToShare(to)
}
