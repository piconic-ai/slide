import { defineHandler } from '@/zero/server'
import { PAGE_POLICY } from '../decks/pages'
import { servicePage } from '../site/service-page'
import {
  parsePeoplePage,
  PEOPLE_PER_PAGE,
  peopleReaderOf,
} from '../follows/people'
import { langOf } from '../site/lang'
import { readSuspension } from '../publication/suspension-store'
import { afterAnswer } from '../app/after-answer'
import { currentOwner } from '../auth/owner-middleware'
import { communitiesFollowedBy } from '../communities/follow-store'
import {
  newCommunitiesBody,
  newCommunitiesTitle,
} from '../communities/list-page'
import { countCommunities, listNewCommunities } from '../communities/list-store'
import { takesTranslatedCovers } from '../site/translated-covers-shared-routes'
import { readShownWords } from '../translations/words-shared-routes'

/**
 * Every community, 50 to a page (F30-AC47). Anyone may read it, signed in or
 * not, and every reader gets the same list; whom they follow is marked in it.
 */
export default defineHandler(async (c) => {
  const page = parsePeoplePage(c.req.query('page') ?? null)
  if (page === null) return c.notFound()
  const [shown, total] = await Promise.all([
    listNewCommunities(c.env.DB, {
      limit: PEOPLE_PER_PAGE,
      offset: (page - 1) * PEOPLE_PER_PAGE,
    }),
    countCommunities(c.env.DB),
  ])
  const viewer =
    (await currentOwner(c, { allowSuspended: true }))?.userId ?? null
  const [following, suspended] = viewer
    ? await Promise.all([
        communitiesFollowedBy(
          c.env.DB,
          viewer,
          shown.map(({ id }) => id),
        ),
        readSuspension(c.env.DB, viewer),
      ])
    : [new Set<number>(), null]
  const reader = peopleReaderOf(viewer, suspended ? null : viewer)
  const lang = langOf(c)
  const name = shown.map((community) => community.name)
  const words = await readShownWords(c.env, afterAnswer(c), { name }, lang)
  c.header('Cache-Control', 'private, no-cache')
  c.header('Referrer-Policy', 'no-referrer')
  c.header(
    'Content-Security-Policy',
    PAGE_POLICY.replace("style-src 'unsafe-inline'", "style-src 'self'"),
  )
  return c.html(
    await servicePage(
      c,
      newCommunitiesTitle(lang),
      newCommunitiesBody(
        {
          communities: shown,
          reader: { ...reader, following },
          page,
          total,
          words,
        },
        lang,
      ),
      'wide',
      // It has no covers, but names to turn back (F50-AC303).
      { translatedCovers: takesTranslatedCovers(c.env) },
    ),
  )
})
