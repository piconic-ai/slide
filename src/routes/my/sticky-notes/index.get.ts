import { defineHandler } from '@/zero/server'
import { homePagePolicy } from '../../../decks/pages'
import { contentBaseOf } from '../../../preview/config'
import { currentOwner } from '../../../auth/owner-middleware'
import { langOf } from '../../../site/lang'
import { privatePage } from '../../../site/private-page-routes'
import { listBody } from '../../../sticky-notes/list-pages'
import { listText } from '../../../sticky-notes/list-text'
import { noteListPolicy } from '../../../sticky-notes/list-policy'
import { filterNotes, parseListQuery } from '../../../sticky-notes/list'
import { listStickyNotesOfUser } from '../../../sticky-notes/list-store'
import { login } from '../../../sticky-notes/list-shared-routes'

export default defineHandler(async (c) => {
  const owner = await currentOwner(c)
  if (!owner) return login(c)
  const lang = langOf(c)
  const contentBase = contentBaseOf(c.env)
  const rows = await listStickyNotesOfUser(
    c.env.DB,
    owner.userId,
    c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
  )
  const query = parseListQuery(c.req.query())
  // Covers stand in the arrangement by slide alone.
  const covered = query.arrange === 'slide' ? filterNotes(rows, query) : []
  return privatePage(
    c,
    listText[lang].title,
    listBody(rows, query, lang, Date.now()),
    200,
    'wide',
    noteListPolicy(homePagePolicy(contentBase), covered),
  )
})
