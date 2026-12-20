import type { Context } from 'hono'
import { accountTitles } from '../decks/pages'
import { privatePage } from '../site/private-page-routes'
import { afterChange } from '../site/form-response-routes'
import { langOf } from '../site/lang'
import { followSignInBody, followTitle } from './pages'
import { isFollowing, type FollowPair } from './store'

export function signInPage(c: Context<{ Bindings: Env }>, slide: string) {
  const lang = langOf(c)
  return privatePage(
    c,
    followTitle(lang),
    followSignInBody(slide, accountTitles(lang).signInLink, lang),
    401,
  )
}

export function afterFollow(
  c: Context<{ Bindings: Env }>,
  pair: FollowPair | null,
  back: string,
) {
  return afterChange(c, back, async () => ({
    following: pair !== null && (await isFollowing(c.env.DB, pair)),
  }))
}
