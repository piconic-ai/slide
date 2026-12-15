import type { Context } from 'hono'
import { listTranslationCaps } from '../communities/handle-routes'
import {
  communityTitleCandidates,
  timelineTitleIds,
} from '../share/list-title-translation'
import type { ReceiveCaps } from '../translations/receive-caps'
import { readTitleEligibility } from '../translations/title-eligibility-store'
import { href as stylesheet } from '../../dist/service-css.json'
import { topPagePolicy } from '../decks/pages'
import { contentBaseOf } from '../preview/config'
import { citedKey } from '../citations/cited-count'
import { readCitedCounts } from '../citations/pair-store'
import { listPublicDecks, type PublicDeck } from '../share/store'
import { toRecentDeck } from '../share/recent'
import type { DeckAfter } from './home-more'
import type { ListPage } from './home-more-query'
import { HOME_ASSET_PATHS } from './home-assets'
import { withInitialSlides } from './home-initial-page'
import { HOME_SSR_CARDS } from './home-timeline'
import { markViewer } from './home-viewer'
import { alternateLinks, type Lang } from './i18n'

export async function timelineEligibility(
  db: D1Database,
  decks: readonly PublicDeck[],
  caps: ReceiveCaps | undefined,
  lang: Lang | null,
) {
  if (!caps) return
  const ids =
    lang === null
      ? timelineTitleIds(decks, caps)
      : [...communityTitleCandidates(decks, lang, caps).keys()]
  return ids.length ? readTitleEligibility(db, ids) : new Map<string, boolean>()
}

export async function recentCards(
  env: Env,
  viewer: string | null,
  page: ListPage<DeckAfter>,
  caps: ReceiveCaps | undefined,
  lang: Lang | null,
) {
  const decks = await listPublicDecks(env.DB, { ...page, viewer })
  const eligibility = await timelineEligibility(env.DB, decks, caps, lang)
  const cited = await readCitedCounts(
    env.DB,
    decks.map((deck) => deck.handle),
    viewer,
  )
  const base = contentBaseOf(env)
  return decks.map((deck) =>
    toRecentDeck(
      deck,
      base,
      cited.get(citedKey(deck.handle, deck.slug)),
      eligibility,
    ),
  )
}

export async function renderHome<E extends { Bindings: Env }>(
  c: Context<E>,
  lang: Lang,
  url: URL,
  member: boolean,
  viewer: string | null,
) {
  const caps = listTranslationCaps(c.env.TRANSLATION_LIMITS)
  const [asset, cards] = await Promise.all([
    c.env.ASSETS.fetch(new Request(new URL(HOME_ASSET_PATHS[lang], url))),
    recentCards(
      c.env,
      viewer,
      { limit: HOME_SSR_CARDS, after: null },
      caps,
      lang,
    ),
  ])
  if (asset.status !== 200)
    throw new Error('Top page asset answered ' + asset.status)
  const shell = await asset.text()
  const headers = new Headers(asset.headers)
  for (const name of [
    'Age',
    'Cf-Cache-Status',
    'CDN-Cache-Control',
    'Cloudflare-CDN-Cache-Control',
    'Content-Length',
    'Content-Encoding',
    'Last-Modified',
    'ETag',
  ])
    headers.delete(name)
  headers.set(
    'Content-Security-Policy',
    topPagePolicy(contentBaseOf(c.env), url.origin),
  )
  headers.set('Referrer-Policy', 'no-referrer')
  headers.set('Link', alternateLinks(c.env.PUBLIC_ORIGIN, url))
  headers.set('X-Service-Stylesheet', stylesheet)

  const body = () =>
    withInitialSlides(
      markViewer(shell, { kind: member ? 'member' : 'visitor' }),
      c,
      lang,
      cards,
      Boolean(viewer),
      caps,
    )
  return {
    body,
    headers,
    validatorInput: () =>
      JSON.stringify([asset.headers.get('ETag') ?? shell, lang, cards, caps]),
  }
}
