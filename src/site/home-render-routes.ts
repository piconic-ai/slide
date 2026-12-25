import type { Context } from 'hono'
import { listNewCommunities } from '../communities/list-store'
import { topPagePolicy } from '../decks/pages'
import { contentBaseOf } from '../preview/config'
import { timelineCandidateIds } from '../share/list-title-translation'
import { translatedImagesEnabled } from '../share/translated-image'
import { listTranslationCaps } from '../translations/list-translation-caps'
import type { ReceiveCaps } from '../translations/receive-caps'
import { href as stylesheet } from '../../dist/service-css.json'
import { HOME_ASSET_PATHS } from './home-assets'
import type { HomeContent } from './home-content'
import {
  carouselPeople,
  toDiscoverCommunity,
  toDiscoverPerson,
} from './home-discover'
import { listPosters } from './home-gatherings-store'
import { withHomeContent } from './home-initial-page'
import type { DeckAfter } from './home-more'
import { HOME_POSTERS_FIRST } from './home-posters'
import { HOME_SLIDES_FIRST, type HomeSlide } from './home-slides'
import { listNewSlides } from './home-slides-store'
import { HOME_CAROUSEL_SHOWN } from './home-timeline'
import { listFollowedPeople, listNewPeople } from './home-timeline-store'
import { timelineEligibility } from './home-title-store'
import { alternateLinks, type Lang } from './i18n'
import { toHomeSlide } from './new-slide'

type Asked = Readonly<{
  viewer: string | null
  limit: number
  after: DeckAfter | null
  except?: readonly string[]
}>

/** The new slides as their cards show them, for a page in `target` or for JSON. */
export async function newSlideCards(
  env: Env,
  asked: Asked,
  caps: ReceiveCaps | undefined,
  target: Lang | 'json',
): Promise<HomeSlide[]> {
  const slides = await listNewSlides(env.DB, asked)
  const eligibility = await timelineEligibility(
    env.DB,
    timelineCandidateIds(slides, caps, target),
  )
  // Without the origin of the slides nothing takes their covers.
  const covered = contentBaseOf(env) !== null
  return slides.map((slide) => toHomeSlide(slide, covered, eligibility))
}

/** Everything the page shows this reader, from its first HTML on (F44-AC48). */
async function readContent(
  env: Env,
  lang: Lang,
  viewer: string | null,
): Promise<HomeContent> {
  const caps = listTranslationCaps(env.TRANSLATION_LIMITS)
  const flag: string = env.TRANSLATED_COVER_SHOTS
  const [{ posters, next, decks }, others, followed, communities] =
    await Promise.all([
      listPosters(env.DB, viewer, { limit: HOME_POSTERS_FIRST, after: null }),
      listNewPeople(env.DB, { viewer, limit: HOME_CAROUSEL_SHOWN }),
      viewer === null
        ? []
        : listFollowedPeople(env.DB, { viewer, limit: HOME_CAROUSEL_SHOWN }),
      listNewCommunities(env.DB, {
        limit: HOME_CAROUSEL_SHOWN,
        offset: 0,
        notFollowedBy: viewer,
      }),
    ])
  const slides = await newSlideCards(
    env,
    { viewer, limit: HOME_SLIDES_FIRST + 1, after: null, except: decks },
    caps,
    lang,
  )
  return {
    posters,
    next,
    slides: slides.slice(0, HOME_SLIDES_FIRST),
    moreSlides: slides.length > HOME_SLIDES_FIRST,
    people: carouselPeople(others, followed, HOME_CAROUSEL_SHOWN).map(
      toDiscoverPerson,
    ),
    communities: communities.map(toDiscoverCommunity),
    signedIn: viewer !== null,
    translationCaps: caps,
    translatedImages: !!caps && translatedImagesEnabled(flag),
  }
}

/** The page as it was built for a language, without its content. */
async function readShell(env: Env, lang: Lang, url: URL) {
  const asset = await env.ASSETS.fetch(
    new Request(new URL(HOME_ASSET_PATHS[lang], url)),
  )
  if (asset.status !== 200)
    throw new Error('Top page asset answered ' + asset.status)
  return { asset, shell: await asset.text() }
}

export async function renderHome<E extends { Bindings: Env }>(
  c: Context<E>,
  lang: Lang,
  url: URL,
  viewer: string | null,
) {
  const [{ asset, shell }, content] = await Promise.all([
    readShell(c.env, lang, url),
    readContent(c.env, lang, viewer),
  ])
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

  const version = asset.headers.get('ETag') ?? shell
  return {
    body: () => withHomeContent(shell, c, lang, content),
    headers,
    validatorInput: () => JSON.stringify([version, lang, content]),
  }
}
