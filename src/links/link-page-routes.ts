import { newestFirst } from '../links/gather'
import { Hono, type Context } from 'hono'
import { defineHandler } from '../app/handler-routes'
import { routePath } from 'hono/route'
import { currentOwner } from '../auth/owner-middleware'
import { communityTitleTranslation } from '../communities/handle-routes'
import { linkedDecks } from '../communities/linked-decks-store'
import { listedSlidePath } from '../share/listed-source'
import { readViews } from '../communities/event-communities-store'
import type { MeetingTalk } from '../communities/external-talk-store'
import { communityCoverOf, communityHref } from '../communities/community'
import { homePagePolicy, PAGE_POLICY } from '../decks/pages'
import { recordFrom } from '../metrics/record-routes'
import { contentBaseOf } from '../preview/config'
import { errorResponse } from '../site/errors'
import { langOf } from '../site/lang'
import { servicePage } from '../site/service-page'
import { gatheringReturnPath, type LinkTarget } from './link-address'
import { linkMissingBody, linkMissingTitle } from './link-missing-page'
import { linkPageBody, linkPageTitle, type LinkPageView } from './link-page'
import type { LinkPage } from './link-page-store'
import {
  gatheringDestinations,
  readLinkPage,
} from './link-page-resolution-store'

type C = Context<{ Bindings: Env }>

const PREFIX = '/link/'

/**
 * What the footer's language switch reopens. Under `/link/` the query is
 * the link's own, `lang` included (F45-AC33), so the switch goes through
 * `/link?to=<path>&lang=…`, which keeps the choice and comes back
 * (F45-AC34). Without a page to come back to, it is `/link` alone.
 */
const switchUrlOf = (c: C, rest: string | null) =>
  new URL(
    rest === null ? '/link' : `/link?to=${encodeURIComponent(PREFIX + rest)}`,
    c.req.url,
  )

/** A 404 counts as an error page shown by this route (F40-AC14). */
const countNotFound = (c: C) =>
  recordFrom(c, {
    name: 'screen_error',
    kind: 'not_found',
    screen: routePath(c),
  })

/**
 * The answer to what cannot be read as an https address (F45-AC13): the
 * common 404. What was written is in no text and no href of it, the footer
 * included.
 */
function refused(c: C) {
  countNotFound(c)
  return errorResponse(c, 'not_found', switchUrlOf(c, null))
}

/** What follows `/link/` as it was sent: `c.req.path` would decode it. */
function sentRestOf(c: C): string {
  const url = new URL(c.req.url)
  return url.pathname.slice(PREFIX.length) + url.search
}

type Shown = Readonly<{
  title: string
  body: Parameters<typeof servicePage>[2]
  status: 200 | 404
  policy: string
  width: 'wide' | 'narrow'
}>

/** A page under `/link/`, with no `Link` header: `?lang=` names no page here. */
async function show(c: C, target: LinkTarget, page: Shown) {
  c.header('Content-Security-Policy', page.policy)
  c.header('Cache-Control', 'no-store')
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
  const talks = new Map<string, LinkPageView['talks'][number]>(
    read.talks.map((talk) => [listedSlidePath(talk), talk]),
  )
  for (const talk of externalTalks) {
    const deck = talk.linkedDeckId && byId.get(talk.linkedDeckId)
    if (!deck) continue
    const path = listedSlidePath(deck)
    const removeLink = managed.has(talk.communityId)
      ? { communityId: talk.communityId, id: talk.id }
      : undefined
    talks.set(path, { ...(talks.get(path) ?? deck), removeLink })
  }
  const shown = [...talks.values()].sort(newestFirst)
  return show(c, target, {
    title: linkPageTitle(read.event),
    body: linkPageBody(
      {
        ...read,
        path: PREFIX + target.rest,
        talks: shown,
        translation: await communityTitleTranslation(c.env, shown, lang),
        externalTalks: externalTalks
          .filter((talk) => !talk.linkedDeckId)
          .map((talk) => ({
            ...talk,
            managedCommunityId: managed.has(talk.communityId)
              ? talk.communityId
              : null,
          })),
        addTo,
        community: community
          ? {
              ...community,
              href: communityHref(community.handle),
              cover: communityCoverOf(community),
            }
          : null,
        contentBase,
      },
      lang,
    ),
    status: 200,
    policy:
      homePagePolicy(contentBase).replace(
        "style-src 'unsafe-inline'",
        "style-src 'self'",
      ) + (externalTalks.some((talk) => !talk.linkedDeckId) ? ' https:' : ''),
    width: 'wide',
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
  })
}

/** The pages of links, open to everyone (F45). */
export const linkPageRoutes = new Hono<{ Bindings: Env }>()

/**
 * Where the footer's language switch of a page of links lands (F45-AC34).
 * The language middleware has kept `?lang=`; this sends the reader back.
 * `to` is read as a page of links and answered with its one path, which
 * starts `/link/<host>`: nothing else, so no other site, is led to.
 * Registered before `/link/*`, which would also match `/link`.
 */
linkPageRoutes.get(
  '/link',
  defineHandler((c) => {
    const path = gatheringReturnPath(c.req.query('to'))
    return path ? c.redirect(path, 302) : refused(c)
  }),
)

/**
 * The page of the links to one address; an address nothing is gathered at
 * answers the page of F45-AC40. The order is F45-AC13's: refuse, move, then
 * the page: of the event the address stands for, or of the links gathered
 * by its key (F45-AC35). An event of another site is looked up by the
 * address as written before the move to the canonical path, which would
 * compare away what tells it from another event (its `www.`, the form its
 * site's rule rewrites).
 */
linkPageRoutes.get(
  '/link/*',
  defineHandler(async (c) => {
    const page = await readLinkPage(
      c.env.DB,
      sentRestOf(c),
      async () => (await currentOwner(c))?.userId ?? null,
    )
    switch (page.kind) {
      case 'refused':
        return refused(c)
      case 'moved':
        return c.redirect(PREFIX + page.rest, 301)
      case 'missing':
        return missing(c, page.target)
      case 'shown':
        return shownPage(c, page.target, page.read, page.viewer, page.external)
    }
  }),
)
