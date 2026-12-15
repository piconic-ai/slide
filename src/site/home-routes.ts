import { Hono } from 'hono'
import { listTranslationCaps } from '../translations/list-translation-caps'
import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import { getCookie } from 'hono/cookie'
import { OWNER_COOKIE } from '../auth/config'
import { currentOwner } from '../auth/owner-middleware'
import { contentBaseOf } from '../preview/config'
import { RECENT_DECKS_SHOWN } from '../share/list-pages'
import { readCitedCounts } from '../citations/pair-store'
import { listPublicDecks } from '../share/store'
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
import type { NoticeVariables } from '../maintenance/notice-middleware'
import { canShareHome } from './home-cache'
import { sharedHomeResponse } from './home-cache-routes'
import { renderHome, recentCards } from './home-render-routes'
import { isMaintenance } from '../maintenance/switch'
import { langOf } from './lang'

type HomeEnv = { Bindings: Env; Variables: NoticeVariables }

export const homeRoutes = new Hono<HomeEnv>()

homeRoutes.get('/', async (c) => {
  const lang = langOf(c)
  const url = new URL(c.req.url)
  const eligible =
    !c.get('noticeShown') &&
    !isMaintenance(c.env.MAINTENANCE) &&
    canShareHome(c.req.raw, c.env.PUBLIC_ORIGIN)
  if (eligible) {
    const cached = await sharedHomeResponse(c, lang)
    if (cached) return cached
  }
  const member = Boolean(getCookie(c, OWNER_COOKIE))
  const owner = member ? await currentOwner(c, { allowSuspended: true }) : null
  const { body, headers, validatorInput } = await renderHome(
    c,
    lang,
    url,
    member,
    owner?.userId ?? null,
  )
  const revalidate = eligible && !headers.has('Set-Cookie')
  headers.set('Cache-Control', revalidate ? 'no-cache' : 'private, no-store')
  if (revalidate) {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(validatorInput()),
    )
    const tag = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
    headers.set('ETag', weakEtag(tag))
    if (matchesIfNoneMatch(c.req.header('If-None-Match'), tag))
      return new Response(null, { status: 304, headers })
  }
  return new Response(body(), { headers })
})

/** The recent public slides requested by the hydrated timeline. */
homeRoutes.get('/api/public/slides', async (c) => {
  const page = parseDeckPage(c.req.query(), RECENT_DECKS_SHOWN)
  if (!page) return c.json({ error: 'bad page' }, 400)
  const owner = await currentOwner(c, { allowSuspended: true })
  c.header('Cache-Control', owner ? 'private, no-store' : 'public, max-age=60')
  c.header('Vary', 'Cookie', { append: true })
  const caps = listTranslationCaps(c.env.TRANSLATION_LIMITS)
  return c.json(
    await recentCards(c.env, owner?.userId ?? null, page, caps, 'json'),
  )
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
