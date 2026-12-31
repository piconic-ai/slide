import { defineHandler } from '@/zero/server'
import { activityBody, activityLogin } from '../../activity/activity-pages'
import { activityText } from '../../activity/activity-text'
import { readDays } from '../../activity/activity-shared-routes'
import { parseActivityQuery } from '../../activity/query'
import { currentOwner } from '../../auth/owner-middleware'
import { homePagePolicy } from '../../decks/pages'
import { contentBaseOf } from '../../preview/config'
import { langOf } from '../../site/lang'
import { privatePage } from '../../site/private-page-routes'
import { takesTranslatedCovers } from '../../site/translated-covers-shared-routes'
import { noteListPolicy } from '../../sticky-notes/list-policy'

/** What the signed-in person did, day by day, for them alone (F54-AC2). */
export default defineHandler(async (c) => {
  const lang = langOf(c)
  const { title } = activityText[lang]
  const owner = await currentOwner(c)
  if (!owner) return privatePage(c, title, activityLogin(lang), 401, 'narrow')
  const query = parseActivityQuery(c.req.query())
  const { deeds, days, next } = await readDays(c, owner, query, query.days)
  const { notes, slides, follows } = deeds
  const isEmpty = !notes.length && !slides.length && !follows.length
  return privatePage(
    c,
    title,
    activityBody({ query, days: { days, next }, isEmpty }, lang),
    200,
    'wide',
    // Of all the notes: the days that are asked for later come into this page.
    noteListPolicy(homePagePolicy(contentBaseOf(c.env)), notes),
    { translatedCovers: takesTranslatedCovers(c.env) },
  )
})
