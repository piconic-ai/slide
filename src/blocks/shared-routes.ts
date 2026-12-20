import type { Context } from 'hono'
import { privatePage } from '../site/private-page-routes'
import { returnToShare } from '../share/path'
import { langOf } from '../site/lang'
import { blockSignInBody, blockTitle } from './pages'

/** Where blocking was asked from: a share or profile path, else /my/slides. */
export const backOf = (input: unknown) => returnToShare(input)

export function signInPage(c: Context<{ Bindings: Env }>, back: string) {
  const lang = langOf(c)
  return privatePage(c, blockTitle(lang), blockSignInBody(back, lang), 401)
}
