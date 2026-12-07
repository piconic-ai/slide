import { Hono, type Context } from 'hono'
import { csrf } from 'hono/csrf'
import { currentOwner } from '../auth/owner-middleware'
import { formOnly } from '../site/form-only-middleware'
import { langOf } from '../site/lang'
import { privatePage } from '../site/private-page-routes'
import { listBody, notesLogin } from './list-pages'
import { listText } from './list-text'
import { colorFilter, listPath } from './list'
import { listStickyNotesOfUser } from './list-store'
import { removeStickyNote } from './store'

export const noteListRoutes = new Hono<{ Bindings: Env }>()
function login(c: Context) {
  const lang = langOf(c)
  return privatePage(c, listText[lang].title, notesLogin(lang), 401, 'narrow')
}

noteListRoutes.get('/', async (c) => {
  const owner = await currentOwner(c)
  if (!owner) return login(c)
  const lang = langOf(c)
  const rows = await listStickyNotesOfUser(
    c.env.DB,
    owner.userId,
    c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
  )
  return privatePage(
    c,
    listText[lang].title,
    listBody(rows, colorFilter(c.req.query('color')), lang),
    200,
    'narrow',
  )
})
noteListRoutes.post('/:id/remove', formOnly, csrf(), async (c) => {
  const owner = await currentOwner(c)
  if (!owner) return login(c)
  await removeStickyNote(c.env.DB, {
    userId: owner.userId,
    id: c.req.param('id'),
  })
  return c.redirect(listPath(colorFilter(c.req.query('color'))), 303)
})
