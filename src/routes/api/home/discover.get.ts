import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { cardLogoSchema } from '../../../site/home-shared-routes'
import { currentOwner } from '../../../auth/owner-middleware'
import { listNewCommunities } from '../../../communities/list-store'
import {
  carouselPeople,
  toDiscoverCommunity,
  toDiscoverPerson,
  type HomeDiscover,
} from '../../../site/home-discover'
import { listNewGatherings } from '../../../site/home-gatherings-store'
import { HOME_CAROUSEL_SHOWN } from '../../../site/home-timeline'
import {
  listFollowedPeople,
  listNewPeople,
} from '../../../site/home-timeline-store'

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
export default defineHandler({ response: homeDiscoverSchema })(async (c) => {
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
})
