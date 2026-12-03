import { Hono, type Context } from 'hono'
import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import { href as stylesheet } from '../../dist/service-css.json'
import { withInitialSlides } from './home-initial-page'
import type { ListPage } from './home-more-query'
import type { DeckAfter } from './home-more'
import { getCookie } from 'hono/cookie'
import { OWNER_COOKIE } from '../auth/config'
import { currentOwner } from '../auth/owner-middleware'
import { topPagePolicy } from '../decks/pages'
import { contentBaseOf } from '../preview/config'
import { RECENT_DECKS_SHOWN } from '../share/list-pages'
import { citedKey } from '../citations/cited-count'
import { readCitedCounts } from '../citations/pair-store'
import { toRecentDeck } from '../share/recent'
import { listPublicDecks } from '../share/store'
import { HOME_ASSET_PATHS } from './home-assets'
import { parseCommunityPage, parseDeckPage } from './home-more-query'
import { toHomeCommunityCard } from '../communities/community-card'
import { listFollowedCommunityTalks } from '../communities/feed-store'
import { listNewCommunities } from '../communities/list-store'
import { toHomeCommunities } from './home-communities'
import { toHomeLists } from './home-lists'
import {
  HOME_COMMUNITIES_SHOWN,
  HOME_FOLLOWING_SHOWN,
  HOME_NEW_COMMUNITIES_SHOWN,
} from './home-shape'
import { HOME_SSR_CARDS } from './home-timeline'
import { markViewer, type HomeViewer } from './home-viewer'
import type { NoticeVariables } from '../maintenance/notice-middleware'
import { alternateLinks } from './i18n'
import { langOf } from './lang'

type HomeEnv = { Bindings: Env; Variables: NoticeVariables }

export const homeRoutes = new Hono<HomeEnv>()

const VISITOR: HomeViewer = { kind: 'visitor' }
const MEMBER: HomeViewer = { kind: 'member' }

async function recentCards(
  c: Context<HomeEnv>,
  viewer: string | null,
  page: ListPage<DeckAfter>,
) {
  const decks = await listPublicDecks(c.env.DB, { ...page, viewer })
  const cited = await readCitedCounts(
    c.env.DB,
    decks.map((deck) => deck.handle),
    viewer,
  )
  const base = contentBaseOf(c.env)
  return decks.map((deck) =>
    toRecentDeck(deck, base, cited.get(citedKey(deck.handle, deck.slug))),
  )
}

/** A validator identifies the built shell and the cards visible to this visitor. */
async function homeValidator(
  asset: string,
  cards: Awaited<ReturnType<typeof recentCards>>,
) {
  const bytes = new TextEncoder().encode(JSON.stringify([asset, cards]))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

homeRoutes.get('/', async (c) => {
  const member = Boolean(getCookie(c, OWNER_COOKIE))
  const lang = langOf(c)
  const [asset, owner] = await Promise.all([
    c.env.ASSETS.fetch(new Request(new URL(HOME_ASSET_PATHS[lang], c.req.url))),
    member ? currentOwner(c, { allowSuspended: true }) : null,
  ])
  if (asset.status !== 200)
    throw new Error(`top page asset answered ${asset.status}`)
  const [shell, cards] = await Promise.all([
    asset.text(),
    recentCards(c, owner?.userId ?? null, {
      limit: HOME_SSR_CARDS,
      after: null,
    }),
  ])
  const headers = new Headers(asset.headers)
  for (const name of [
    'Content-Length',
    'Content-Encoding',
    'Last-Modified',
    'ETag',
  ])
    headers.delete(name)
  headers.set(
    'Content-Security-Policy',
    topPagePolicy(contentBaseOf(c.env), new URL(c.req.url).origin),
  )
  headers.set('Cache-Control', member ? 'private, no-store' : 'no-cache')
  headers.set('Referrer-Policy', 'no-referrer')
  headers.set('Link', alternateLinks(c.env.PUBLIC_ORIGIN, new URL(c.req.url)))
  headers.set('X-Service-Stylesheet', stylesheet)
  c.set('serviceStylesheet', true)
  if (!member && c.get('noticeShown') !== true) {
    const tag = await homeValidator(asset.headers.get('ETag') ?? shell, cards)
    headers.set('ETag', weakEtag(tag))
    if (matchesIfNoneMatch(c.req.header('If-None-Match'), tag))
      return new Response(null, { status: 304, headers })
  }
  return new Response(
    withInitialSlides(
      markViewer(shell, member ? MEMBER : VISITOR),
      c,
      lang,
      cards,
      Boolean(owner),
    ),
    { headers },
  )
})

/** The recent public slides requested by the hydrated timeline. */
homeRoutes.get('/api/public/slides', async (c) => {
  const page = parseDeckPage(c.req.query(), RECENT_DECKS_SHOWN)
  if (!page) return c.json({ error: 'bad page' }, 400)
  const owner = await currentOwner(c, { allowSuspended: true })
  c.header('Cache-Control', owner ? 'private, no-store' : 'public, max-age=60')
  c.header('Vary', 'Cookie', { append: true })
  return c.json(await recentCards(c, owner?.userId ?? null, page))
})

/**
 * The newest communities the top page fetches after it loads (F30-AC48).
 * Every visitor gets the same list, whoever made them, so a shared cache
 * may keep it for a minute.
 */
homeRoutes.get('/api/public/communities', async (c) => {
  const page = parseCommunityPage(c.req.query(), HOME_NEW_COMMUNITIES_SHOWN)
  if (!page) return c.json({ error: 'bad page' }, 400)
  const shown = await listNewCommunities(c.env.DB, {
    limit: page.limit,
    offset: 0,
    after: page.after,
  })
  c.header('Cache-Control', 'public, max-age=60')
  return c.json(shown.map(toHomeCommunityCard))
})

/**
 * What the top page shows a signed-in visitor: the new slides of the people
 * they follow. It asks after the page loads. The answer is personal;
 * a request without a session is answered with nothing.
 */
homeRoutes.get('/api/home', async (c) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('Vary', 'Cookie', { append: true })
  const page = parseDeckPage(c.req.query(), HOME_FOLLOWING_SHOWN)
  if (!page) return c.json({ error: 'bad page' }, 400)
  const owner = await currentOwner(c)
  if (!owner) return c.json(null)
  const following = await listPublicDecks(c.env.DB, {
    limit: page.limit,
    viewer: owner.userId,
    followedBy: owner.userId,
    after: page.after,
  })
  const citedBy = await readCitedCounts(
    c.env.DB,
    following.map((deck) => deck.handle),
    owner.userId,
  )
  return c.json(toHomeLists(following, contentBaseOf(c.env), citedBy))
})

/**
 * What the "followed communities" tab shows a signed-in visitor: the
 * newest public slides of the communities they follow, as the people's are
 * asked for above; none for a visitor who follows no community
 * (F03-AC169). Null for a request without a session (F03-AC168).
 */
homeRoutes.get('/api/home/communities', async (c) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('Vary', 'Cookie', { append: true })
  const page = parseDeckPage(c.req.query(), HOME_COMMUNITIES_SHOWN)
  if (!page) return c.json({ error: 'bad page' }, 400)
  const owner = await currentOwner(c)
  if (!owner) return c.json(null)
  const talks = await listFollowedCommunityTalks(c.env.DB, {
    viewer: owner.userId,
    limit: page.limit,
    offset: 0,
    after: page.after,
  })
  const citedBy = await readCitedCounts(
    c.env.DB,
    talks.map((talk) => talk.handle),
    owner.userId,
  )
  return c.json(toHomeCommunities(talks, contentBaseOf(c.env), citedBy))
})
