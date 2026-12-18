import { Hono } from 'hono'
import { defineHandler } from '../app/handler-routes'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import {
  recentDeckSchema,
  cardCommunitySchema,
  cardLogoSchema,
} from './home-routes'
import { listTranslationCaps } from '../translations/list-translation-caps'
import { timelineCandidateIds } from '../share/list-title-translation'
import { timelineEligibility } from './home-title-store'
import { currentOwner } from '../auth/owner-middleware'
import { readCitedCounts } from '../citations/pair-store'
import { listNewCommunities } from '../communities/list-store'
import { contentBaseOf } from '../preview/config'
import {
  carouselPeople,
  toDiscoverCommunity,
  toDiscoverPerson,
  toFollowingDecks,
  type HomeDiscover,
} from './home-discover'
import { listNewGatherings } from './home-gatherings-store'
import { parseDeckPage } from './home-more-query'
import { HOME_CAROUSEL_SHOWN, HOME_TIMELINE_FIRST } from './home-timeline'
import {
  listFollowedPeople,
  listFollowingSlides,
  listNewPeople,
} from './home-timeline-store'

/** The two answers the top page's timeline asks for besides the recent slides. */
export const homeTimelineRoutes = new Hono<{ Bindings: Env }>()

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
homeTimelineRoutes.get(
  '/api/home/following-slides',
  defineHandler({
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
  }),
)

const homeDiscoverSchema = z.strictObject({
  signedIn: z.boolean(),
  gatherings: z
    .array(
      z.strictObject({
        title: z.string(),
        href: z.string(),
        communityName: z.string().nullable(),
        slideCount: z.number(),
        sampleTitles: z.array(z.string()).readonly(),
      }),
    )
    .readonly(),
  people: z
    .array(
      z.strictObject({
        handle: z.string(),
        name: z.string(),
        href: z.string(),
        avatarUrl: z.string().nullable(),
        initial: z.string(),
        followsYou: z.boolean(),
        following: z.boolean(),
      }),
    )
    .readonly(),
  communities: z
    .array(
      z.strictObject({
        handle: z.string(),
        name: z.string(),
        description: z.string(),
        href: z.string(),
        logo: cardLogoSchema,
      }),
    )
    .readonly(),
})

/**
 * What the "all" timeline's carousels show (F44-AC17, F44-AC18): the people
 * who registered most recently, those the visitor does not follow first and
 * then those they follow (never the visitor, nor who they muted or blocked),
 * and the communities made most recently, less those the visitor follows.
 * The same for every visitor who is not signed in, so a shared cache may
 * keep it for a minute.
 */
homeTimelineRoutes.get(
  '/api/home/discover',
  defineHandler({ response: homeDiscoverSchema })(async (c) => {
    const owner = await currentOwner(c)
    const viewer = owner?.userId ?? null
    c.header(
      'Cache-Control',
      viewer === null ? 'public, max-age=60' : 'private, no-store',
    )
    c.header('Vary', 'Cookie', { append: true })
    const [notFollowed, followed, communities, gatherings] = await Promise.all([
      listNewPeople(c.env.DB, { viewer, limit: HOME_CAROUSEL_SHOWN }),
      viewer === null
        ? []
        : listFollowedPeople(c.env.DB, { viewer, limit: HOME_CAROUSEL_SHOWN }),
      listNewCommunities(c.env.DB, {
        limit: HOME_CAROUSEL_SHOWN,
        offset: 0,
        notFollowedBy: viewer,
      }),
      listNewGatherings(c.env.DB, viewer, HOME_CAROUSEL_SHOWN),
    ])
    const answer: HomeDiscover = {
      signedIn: viewer !== null,
      gatherings,
      people: carouselPeople(notFollowed, followed, HOME_CAROUSEL_SHOWN).map(
        toDiscoverPerson,
      ),
      communities: communities.map(toDiscoverCommunity),
    }
    return answer
  }),
)
