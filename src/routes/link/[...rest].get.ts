import { routeOf } from '@/zero/shared'
import { gatheredSlides } from '../../links/gathered-slides'
import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../auth/owner-middleware'
import { communityTitleTranslation } from '../../communities/handle-routes'
import { linkedDecks } from '../../communities/linked-decks-store'
import { listedSlidePath } from '../../share/listed-source'
import { readViews } from '../../communities/event-communities-store'
import type { MeetingTalk } from '../../communities/external-talk-store'
import { communityHref } from '../../communities/community'
import { homePagePolicy, PAGE_POLICY } from '../../decks/pages'
import { contentBaseOf } from '../../preview/config'
import { langOf } from '../../site/lang'
import { servicePage } from '../../site/service-page'
import type { LinkTarget } from '../../links/link-address'
import {
  linkMissingBody,
  linkMissingTitle,
} from '../../links/link-missing-page'
import {
  linkPageBody,
  linkPageTitle,
  type LinkPageView,
} from '../../links/link-page'
import type { LinkPage } from '../../links/link-page-store'
import {
  gatheringDestinations,
  readLinkPage,
} from '../../links/link-page-resolution-store'
import {
  C,
  refused,
  countNotFound,
  switchUrlOf,
} from '../../links/link-page-shared-routes'

/** What follows `/link/` as it was sent: `c.req.path` would decode it. */
function sentRestOf(c: C): string {
  const url = new URL(c.req.url)
  return url.pathname.slice((routeOf('GET /link') + '/').length) + url.search
}

type Shown = Readonly<{
  title: string
  body: Parameters<typeof servicePage>[2]
  status: 200 | 404
  policy: string
  width: 'wide' | 'narrow'
  /** Whether anybody who is not signed in gets the same. */
  forAnyone: boolean
}>

/** A page under `/link/`, with no `Link` header: `?lang=` names no page here. */
async function show(c: C, target: LinkTarget, page: Shown) {
  c.header('Content-Security-Policy', page.policy)
  // Safari and Firefox take a reader back to a page as they left it only where
  // it may be stored (F53-AC11).
  c.header(
    'Cache-Control',
    page.forAnyone ? 'private, no-cache' : 'private, no-store',
  )
  c.header('Referrer-Policy', 'no-referrer')
  return c.html(
    await servicePage(c, page.title, page.body, page.width, {
      languageSwitchUrl: switchUrlOf(c, target.rest),
    }),
    page.status,
  )
}

async function shownPage(
  c: C,
  target: LinkTarget,
  read: LinkPage,
  viewer: string | null,
  externalTalks: readonly MeetingTalk[],
) {
  const first = externalTalks[0]
  const community =
    read.community ??
    (first
      ? (await readViews(c.env.DB, [first.communityId])).get(first.communityId)
      : null)
  const addTo = viewer
    ? await gatheringDestinations(c.env.DB, viewer, read, externalTalks)
    : []
  const managed = new Set(addTo.map((community) => community.id))
  const lang = langOf(c)
  const contentBase = contentBaseOf(c.env)
  const byId = await linkedDecks(
    c.env.DB,
    externalTalks.flatMap((talk) =>
      talk.linkedDeckId ? [talk.linkedDeckId] : [],
    ),
    viewer,
  )
  const { decks, talks } = gatheredSlides(read.talks, externalTalks, byId)
  const removeLinks = new Map(
    externalTalks.flatMap(({ communityId, id, linkedDeckId }) => {
      const deck = linkedDeckId && byId.get(linkedDeckId)
      return deck && managed.has(communityId)
        ? [[listedSlidePath(deck), { communityId, id }]]
        : []
    }),
  )
  const shown: LinkPageView['talks'] = decks.map((deck) => ({
    ...deck,
    removeLink: removeLinks.get(listedSlidePath(deck)),
  }))
  return show(c, target, {
    title: linkPageTitle(read.event),
    body: linkPageBody(
      {
        ...read,
        path: routeOf('GET /link') + '/' + target.rest,
        talks: shown,
        translation: await communityTitleTranslation(c.env, shown, lang),
        externalTalks: talks.map((talk) => ({
          ...talk,
          managedCommunityId: managed.has(talk.communityId)
            ? talk.communityId
            : null,
        })),
        addTo,
        community: community
          ? { ...community, href: communityHref(community.handle) }
          : null,
      },
      lang,
    ),
    status: 200,
    policy:
      homePagePolicy(contentBase).replace(
        "style-src 'unsafe-inline'",
        "style-src 'self'",
      ) + (talks.length ? ' https:' : ''),
    width: 'wide',
    forAnyone: viewer === null,
  })
}

/** The page of an address no slides are gathered at (F45-AC40). */
function missing(c: C, target: LinkTarget) {
  countNotFound(c)
  const lang = langOf(c)
  return show(c, target, {
    title: linkMissingTitle(lang),
    body: linkMissingBody(`https://${target.rest}`, lang),
    status: 404,
    policy: PAGE_POLICY.replace(
      "style-src 'unsafe-inline'",
      "style-src 'self'",
    ),
    width: 'narrow',
    forAnyone: false,
  })
}

/**
 * The page of the links to one address; an address nothing is gathered at
 * answers the page of F45-AC40. The order is F45-AC13's: refuse, move, then
 * the page: of the event the address stands for, or of the links gathered
 * by its key (F45-AC35). An event of another site is looked up by the
 * address as written before the move to the canonical path, which would
 * compare away what tells it from another event (its `www.`, the form its
 * site's rule rewrites).
 */
export default defineHandler(async (c) => {
  const page = await readLinkPage(
    c.env.DB,
    sentRestOf(c),
    async () => (await currentOwner(c))?.userId ?? null,
  )
  switch (page.kind) {
    case 'refused':
      return refused(c)
    case 'moved':
      return c.redirect(routeOf('GET /link') + '/' + page.rest, 301)
    case 'missing':
      return missing(c, page.target)
    case 'shown':
      return shownPage(c, page.target, page.read, page.viewer, page.external)
  }
})
