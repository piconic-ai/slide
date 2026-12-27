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
 * Reports the stored mute, and after a release the stored follows as well:
 * the viewer shows the follow control again, and another tab may have
 * changed them. Of an author who is still muted the reader is not told that they
 * follow the reader (F21-AC69). A suspended author answers like an unknown handle.
 */
export function afterMute(
  c: Context<{ Bindings: Env }>,
  pair: Parameters<typeof hasMuted>[1] | null,
  back: string,
  reportFollow = false,
) {
  return afterChange(c, back, async () => {
    if (pair === null)
      return { muted: false, following: false, followsYou: false }
    const { muter, muted: author } = pair
    const [muted, following, followsYou] = await Promise.all([
      hasMuted(c.env.DB, pair),
      reportFollow &&
        isFollowing(c.env.DB, { follower: muter, followee: author }),
      reportFollow &&
        isFollowing(c.env.DB, { follower: author, followee: muter }),
    ])
    return { muted, following, followsYou: followsYou && !muted }
  })
}
