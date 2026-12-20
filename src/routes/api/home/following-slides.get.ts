import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import {
  recentDeckSchema,
  cardCommunitySchema,
} from '../../../site/home-shared-routes'
import { listTranslationCaps } from '../../../translations/list-translation-caps'
import { timelineCandidateIds } from '../../../share/list-title-translation'
import { timelineEligibility } from '../../../site/home-title-store'
import { currentOwner } from '../../../auth/owner-middleware'
import { readCitedCounts } from '../../../citations/pair-store'
import { contentBaseOf } from '../../../preview/config'
import { toFollowingDecks } from '../../../site/home-discover'
import { parseDeckPage } from '../../../site/home-more-query'
import { HOME_TIMELINE_FIRST } from '../../../site/home-timeline'
import { listFollowingSlides } from '../../../site/home-timeline-store'

const followingDeckSchema = recentDeckSchema.extend({
  source: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('person') }),
    z.strictObject({
      kind: z.literal('community'),
      ...cardCommunitySchema.shape,
    }),
  ]),
})

/**
 * The "following" tab (F44-AC5): the slides of the people and the
 * communities the signed-in visitor follows, as one list. The answer is one
 * person's, and no cache keeps it; a request without a session is answered
 * with nothing (F44-AC8).
 */
export default defineHandler({
  response: z.array(followingDeckSchema).readonly().nullable(),
})(async (c) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('Vary', 'Cookie', { append: true })
  const page = parseDeckPage(c.req.query(), HOME_TIMELINE_FIRST)
  if (!page)
    throw new HTTPException(400, { res: c.json({ error: 'bad page' }, 400) })
  const owner = await currentOwner(c)
  if (!owner) return null
  const slides = await listFollowingSlides(c.env.DB, {
    viewer: owner.userId,
    limit: page.limit,
    after: page.after,
  })
  const citedBy = await readCitedCounts(
    c.env.DB,
    slides.map((slide) => slide.handle),
    owner.userId,
  )
  const caps = listTranslationCaps(c.env.TRANSLATION_LIMITS)
  const ids = timelineCandidateIds(slides, caps, 'json')
  const eligibility = await timelineEligibility(c.env.DB, ids)
  return toFollowingDecks(slides, contentBaseOf(c.env), citedBy, eligibility)
})
