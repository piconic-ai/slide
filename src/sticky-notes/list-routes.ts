import { Hono, type Context } from 'hono'
import { csrf } from 'hono/csrf'
import { defineHandler } from '../app/handler-routes'
import { z } from 'zod'
import { homePagePolicy } from '../decks/pages'
import { contentBaseOf } from '../preview/config'
import { currentOwner } from '../auth/owner-middleware'
import { formOnly } from '../site/form-only-middleware'
import { langOf } from '../site/lang'
import { privatePage } from '../site/private-page-routes'
import { listBody, notesLogin } from './list-pages'
import { listText } from './list-text'
import { noteListPolicy } from './list-policy'
import { filterNotes, parseListQuery, listPath } from './list'
import { listStickyNotesOfUser } from './list-store'
import { removeStickyNote } from './store'

export const noteListRoutes = new Hono<{ Bindings: Env }>()
function login(c: Context) {
  const lang = langOf(c)
  return privatePage(c, listText[lang].title, notesLogin(lang), 401, 'narrow')
}

noteListRoutes.get(
  '/',
  defineHandler(async (c) => {
    const owner = await currentOwner(c)
    if (!owner) return login(c)
    const lang = langOf(c)
    const contentBase = contentBaseOf(c.env)
    const rows = await listStickyNotesOfUser(
      c.env.DB,
      owner.userId,
      c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
      contentBase,
    )
    const query = parseListQuery(c.req.query())
    return privatePage(
      c,
      listText[lang].title,
      listBody(rows, query, lang, Date.now()),
      200,
      'wide',
      noteListPolicy(homePagePolicy(contentBase), filterNotes(rows, query)),
    )
  }),
)
noteListRoutes.post(
  '/:id/remove',
  defineHandler({ param: z.object({ id: z.string() }) })(
    formOnly,
    csrf(),
    async (c, { param }) => {
      const owner = await currentOwner(c)
      if (!owner) return login(c)
      await removeStickyNote(c.env.DB, {
        userId: owner.userId,
        id: param.id,
      })
      return c.redirect(listPath(parseListQuery(c.req.query())), 303)
    },
  ),
)
