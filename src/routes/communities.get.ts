import { defineHandler } from '@/zero/server'
import { PAGE_POLICY } from '../decks/pages'
import { servicePage } from '../site/service-page'
import { parsePeoplePage, PEOPLE_PER_PAGE } from '../follows/people'
import { langOf } from '../site/lang'
import { toCommunityCard } from '../communities/community-card'
import {
  newCommunitiesBody,
  newCommunitiesTitle,
} from '../communities/list-page'
import { countCommunities, listNewCommunities } from '../communities/list-store'

/**
 * Every community, 50 to a page (F30-AC47). Anyone may read it, signed in
 * or not, and every reader gets the same list.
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
  const lang = langOf(c)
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
        { cards: shown.map(toCommunityCard), page, total },
        lang,
      ),
      'wide',
    ),
  )
})
