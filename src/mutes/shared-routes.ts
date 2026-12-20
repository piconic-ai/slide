import type { Context } from 'hono'
import { privatePage } from '../site/private-page-routes'
import { isFollowing } from '../follows/store'
import { afterChange } from '../site/form-response-routes'
import { langOf } from '../site/lang'
import { muteSignInBody, muteTitle } from './pages'
import { hasMuted } from './store'

export function signInPage(c: Context<{ Bindings: Env }>, slide: string) {
  const lang = langOf(c)
  return privatePage(c, muteTitle(lang), muteSignInBody(slide, lang), 401)
}

/**
 * Reports the stored mute, and after a release the stored follow as well:
 * the viewer shows the follow control again, and another tab may have
 * changed it. A suspended author answers like an unknown handle.
 */
export function afterMute(
  c: Context<{ Bindings: Env }>,
  pair: Parameters<typeof hasMuted>[1] | null,
  back: string,
  reportFollow = false,
) {
  return afterChange(c, back, async () => {
    if (pair === null) return { muted: false, following: false }
    const [muted, following] = await Promise.all([
      hasMuted(c.env.DB, pair),
      reportFollow &&
        isFollowing(c.env.DB, { follower: pair.muter, followee: pair.muted }),
    ])
    return { muted, following }
  })
}
