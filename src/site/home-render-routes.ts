import type { Context } from 'hono'
import { afterAnswer, type Later } from '../app/after-answer'
import { hidesSomeone } from '../blocks/store'
import { listNewCommunities } from '../communities/list-store'
import { topPagePolicy } from '../decks/pages'
import { contentBaseOf } from '../preview/config'
import { readKeptSlides, withKeptSlides } from '../share/kept-list-store'
import { deckName } from '../share/list-pages'
import { timelineCandidateIds } from '../share/list-title-translation'
import { listTranslationCaps } from '../translations/list-translation-caps'
import type { ReceiveCaps } from '../translations/receive-caps'
import { readShownWords } from '../translations/words-shared-routes'
import { href as stylesheet } from '../../dist/service-css.json'
import { HOME_ASSET_PATHS } from './home-assets'
import { sharedHomeLists } from './home-cache-routes'
import type { HomeContent, HomeLists } from './home-content'
import { listPosters } from './home-gatherings-store'
import { withHomeContent } from './home-initial-page'
import type { DeckAfter } from './home-more'
import { parseDeckPage, type ListPage } from './home-more-query'
import {
  HOME_NEWCOMERS_SHOWN,
  peopleToShow,
  toHomeCommunity,
  toHomePerson,
} from './home-newcomers'
import {
  HOME_POSTERS_FIRST,
  HOME_POSTERS_STEP,
  posterInLanguage,
  type Poster,
  type Posters,
} from './home-posters'
import { pressesOf, type HomePress } from './home-presses'
import {
  firstSlides,
  HOME_SLIDES_FIRST,
  HOME_SLIDES_STEP,
  receiveSlides,
  type HomeSlide,
  type MoreSlides,
} from './home-slides'
import { listNewSlides } from './home-slides-store'
import { timelineEligibility } from './home-title-store'
import { alternateLinks, type Lang } from './i18n'
import { listFollowedPeople, listNewPeople } from './new-people-store'
import { toHomeSlide } from './new-slide'
import { inLanguage } from './shown-slide'
import { takesTranslatedCovers } from './translated-covers-shared-routes'

type Asked = Readonly<{
  viewer: string | null
  limit: number
  after: DeckAfter | null
  except?: readonly string[]
}>

/**
 * The new slides as their cards show them, for a page in `target` or for JSON, and for
 * a reader of `lang` if the request tells one.
 */
export async function newSlideCards(
  env: Env,
  asked: Asked,
  caps: ReceiveCaps | undefined,
  target: Lang | 'json',
  lang: Lang | null = target === 'json' ? null : target,
): Promise<HomeSlide[]> {
  const slides = await listNewSlides(env.DB, asked)
  // Without the origin of the slides nothing takes their covers.
  const covered = contentBaseOf(env) !== null
  const named = slides.map((slide) => ({
    title: deckName(slide),
    event: slide.event,
    cover: { kind: 'deployment', id: slide.deploymentId } as const,
  }))
  const [eligibility, kept] = await Promise.all([
    timelineEligibility(env.DB, timelineCandidateIds(slides, caps, target)),
    lang ? readKeptSlides(env, named, lang) : undefined,
  ])
  return slides.map((slide) =>
    inLanguage(toHomeSlide(slide, covered, eligibility), kept),
  )
}

/** Posters with what is kept for their reader: of their names, and of their slides. */
export async function postersInLanguage<P extends Poster>(
  env: Env,
  later: Later,
  posters: readonly P[],
  lang: Lang,
) {
  const name = posters.map(({ title }) => title)
  const [shown, words] = await Promise.all([
    withKeptSlides(env, posters, lang),
    readShownWords(env, later, { name }, lang),
  ])
  return shown.map((poster) => posterInLanguage(poster, words))
}

/** The slides of the page: its first posters, and the first on none of them. */
export async function readLists(
  env: Env,
  later: Later,
  lang: Lang,
  viewer: string | null,
): Promise<HomeLists> {
  const { posters, next, decks } = await listPosters(env.DB, viewer, {
    limit: HOME_POSTERS_FIRST,
    after: null,
  })
  const [inTheirLanguage, slides] = await Promise.all([
    postersInLanguage(env, later, posters, lang),
    newSlideCards(
      env,
      { viewer, limit: HOME_SLIDES_FIRST + 1, after: null, except: decks },
      listTranslationCaps(env.TRANSLATION_LIMITS),
      lang,
    ),
  ])
  return {
    posters: inTheirLanguage,
    next,
    slides: slides.slice(0, HOME_SLIDES_FIRST),
    moreSlides: slides.length > HOME_SLIDES_FIRST,
  }
}

/** The list of new slides after one press more: until there is one to show. */
async function moreSlides(
  before: MoreSlides,
  posters: Posters['posters'],
  first: readonly HomeSlide[],
  read: (page: ListPage<DeckAfter>) => Promise<readonly HomeSlide[]>,
): Promise<MoreSlides> {
  let list = before
  while (list.next !== null) {
    const query = list.next
    const page = parseDeckPage(
      Object.fromEntries(new URLSearchParams(query)),
      HOME_SLIDES_STEP + 1,
    )
    if (!page) break
    const standing = new Set(
      [
        ...posters.flatMap(({ slides }) => slides),
        ...first,
        ...list.added.flatMap(({ slides }) => slides),
      ].map(({ href }) => href),
    )
    list = receiveSlides(list, query, await read(page), (href) =>
      standing.has(href),
    )
    if (list.added.at(-1)?.slides.length) break
  }
  return list
}

/**
 * The same for one reader. Who hides nobody's slides sees what every visitor
 * does, and the shared cache has that.
 */
async function listsFor(c: Context, lang: Lang, viewer: string | null) {
  const env = c.env as Env
  const shared = await sharedHomeLists(
    c,
    lang,
    async () => viewer === null || !(await hidesSomeone(env.DB, viewer)),
  )
  return shared ?? readLists(env, afterAnswer(c), lang, viewer)
}

/**
 * The lists after some presses of "show more", as the scripts of the page would
 * have them by the same steps (F53-AC11).
 */
async function pressed(
  env: Env,
  later: Later,
  lang: Lang,
  viewer: string | null,
  first: HomeLists,
  presses: readonly HomePress[],
): Promise<Pick<HomeContent, 'posters' | 'next' | 'kept'>> {
  let { posters, next } = first
  let kept: MoreSlides | null = null
  const caps = listTranslationCaps(env.TRANSLATION_LIMITS)
  for (const press of presses) {
    if (press === 'posters') {
      if (!next) continue
      const limit = HOME_POSTERS_STEP
      const came = await listPosters(env.DB, viewer, { limit, after: next })
      const shown = await postersInLanguage(env, later, came.posters, lang)
      posters = [...posters, ...shown]
      next = came.next
      continue
    }
    const list: MoreSlides = kept ?? firstSlides(first.slides, first.moreSlides)
    kept = await moreSlides(list, posters, first.slides, (page) =>
      newSlideCards(env, { ...page, viewer }, caps, lang),
    )
  }
  return { posters, next, kept }
}

/** Everything the page shows this reader, from its first HTML on (F44-AC48). */
async function readContent(
  c: Context,
  lang: Lang,
  viewer: string | null,
  presses: readonly HomePress[],
): Promise<HomeContent> {
  const env = c.env as Env
  const later = afterAnswer(c)
  const caps = listTranslationCaps(env.TRANSLATION_LIMITS)
  const [lists, others, followed, communities] = await Promise.all([
    listsFor(c, lang, viewer),
    listNewPeople(env.DB, { viewer, limit: HOME_NEWCOMERS_SHOWN }),
    viewer === null
      ? []
      : listFollowedPeople(env.DB, { viewer, limit: HOME_NEWCOMERS_SHOWN }),
    listNewCommunities(env.DB, {
      limit: HOME_NEWCOMERS_SHOWN,
      offset: 0,
      notFollowedBy: viewer,
    }),
  ])
  const name = communities.map((community) => community.name)
  const [added, words] = await Promise.all([
    pressed(env, later, lang, viewer, lists, presses),
    readShownWords(env, later, { name }, lang),
  ])
  return {
    ...lists,
    ...added,
    people: peopleToShow(others, followed, HOME_NEWCOMERS_SHOWN).map(
      toHomePerson,
    ),
    communities: communities.map((one) => toHomeCommunity(one, words)),
    signedIn: viewer !== null,
    translationCaps: caps,
    translatedImages: takesTranslatedCovers(env),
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
    readContent(c, lang, viewer, pressesOf(url)),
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
  headers.set('Content-Security-Policy', topPagePolicy(contentBaseOf(c.env)))
  headers.set('Referrer-Policy', 'no-referrer')
  headers.set('Link', alternateLinks(c.env.PUBLIC_ORIGIN, url))
  headers.set('X-Service-Stylesheet', stylesheet)

  const version = asset.headers.get('ETag') ?? shell
  return {
    body: () => withHomeContent(shell, c, lang, url, content),
    headers,
    validatorInput: () => JSON.stringify([version, lang, content]),
  }
}
