import { newestFirst } from '../links/gather'
import { servicePage } from '../site/service-page'
import { takesTranslatedCovers } from '../site/translated-covers-shared-routes'
import type { Context } from 'hono'
import type { Community, CommunityLink } from './community'
import { afterAnswer } from '../app/after-answer'
import { currentOwner } from '../auth/owner-middleware'
import { homePagePolicy } from '../decks/pages'
import { linkedDecks } from './linked-decks-store'
import { eventPagePath } from '../links/link-address'
import { eventNameOf, headingOf } from '../links/link-heading'
import { type Poster, posterInLanguage, posterOf } from '../site/home-posters'
import { shownDeck, type ShownDeck } from '../site/shown-slide'
import { readKeptSlides, withKeptSlides } from '../share/kept-list-store'
import { contentBaseOf } from '../preview/config'
import type { SharePath } from '../share/path'
import { alternateLinks, type Lang } from '../site/i18n'
import {
  allowedCommunityTitles,
  communityTitleCandidates,
  type CommunityTitleTranslation,
} from '../share/list-title-translation'
import { listTranslationCaps } from '../translations/list-translation-caps'
import { shownWords } from '../translations/shown-words'
import { readTitleEligibility } from '../translations/title-eligibility-store'
import { readShownWords } from '../translations/words-shared-routes'
import { langOf } from '../site/lang'
import {
  communityPageBody,
  communityPageTitle,
  communityTabPath,
  type CommunityTab,
  type CommunityTabView,
} from './community-page'
import {
  PEOPLE_PER_PAGE,
  parsePeoplePage,
  peopleReaderOf,
} from '../follows/people'
import {
  communityFollowersFrame,
  communityFollowFrame,
  communityFollowState,
} from './follow-frames'
import { showCommunityEdit } from './edit-shared-routes'
import { communityRole } from './role-store'
import { isFollowingCommunity } from './follow-store'
import {
  countCommunityFollowers,
  listCommunityFollowers,
} from './followers-store'
import { findCommunity, readCommunityTalks } from './page-store'

/** A share path that names a handle: not a redirect, and readable. */
export type HandlePath = Exclude<SharePath, { kind: 'redirect' | 'invalid' }>

/**
 * The part of a community's page a path under its handle opens: the links
 * at `/@handle`, the slides at `/@handle/slides`, the followers at
 * `/@handle/followers`; `edit` is the editing page. Any other path is not
 * a community's.
 */
export type CommunityPath =
  | Readonly<{ kind: 'tab'; tab: CommunityTab }>
  | Readonly<{ kind: 'edit' }>

export function communityPathOf(path: HandlePath): CommunityPath | null {
  if (path.kind === 'profile') return { kind: 'tab', tab: 'links' }
  if (path.kind === 'people' && path.list === 'followers')
    return { kind: 'tab', tab: 'followers' }
  if (path.kind === 'deck' && path.slug === 'slides')
    return { kind: 'tab', tab: 'slides' }
  if (path.kind === 'deck' && path.slug === 'edit') return { kind: 'edit' }
  return null
}

/** The id of a community as `handles` keeps it, read as its number. */
const communityIdOf = (id: string) =>
  /^[1-9][0-9]{0,15}$/u.test(id) && Number.isSafeInteger(Number(id))
    ? Number(id)
    : null

export async function communityTitleTranslation(
  env: Env,
  talks: Parameters<typeof communityTitleCandidates>[0],
  lang: Lang,
): Promise<CommunityTitleTranslation | undefined> {
  const caps = listTranslationCaps(env.TRANSLATION_LIMITS)
  if (!caps) return
  const candidates = communityTitleCandidates(talks, lang, caps)
  if (!candidates.size) return
  const eligibility = await readTitleEligibility(env.DB, [...candidates.keys()])
  return allowedCommunityTitles(candidates, eligibility, caps)
}

/** What a list of slides knows of their titles and covers in the language of the page. */
export async function titlesOf(
  env: Env,
  decks: readonly (ShownDeck &
    Parameters<typeof communityTitleCandidates>[0][number])[],
  lang: Lang,
) {
  const [translation, kept] = await Promise.all([
    communityTitleTranslation(env, decks, lang),
    readKeptSlides(
      env,
      decks.map((deck) => shownDeck(deck)),
      lang,
    ),
  ])
  return { translation, kept }
}

type DatedDeck = ShownDeck & Readonly<{ publishedAt: number }>

/**
 * A gathering of the community as the top page shows one: the slides kept here,
 * those that a community listed by their address among them, and then the others.
 */
function gatheringPoster(
  link: CommunityLink,
  linked: ReadonlyMap<string, DatedDeck>,
) {
  const decks = new Map<string, DatedDeck>(
    link.talks.map((talk) => [talk.deckId, talk]),
  )
  for (const { linkedDeckId } of link.externalTalks) {
    const deck = linkedDeckId === null ? undefined : linked.get(linkedDeckId)
    if (deck && !decks.has(deck.deckId)) decks.set(deck.deckId, deck)
  }
  return posterOf({
    title: headingOf(link),
    event: { id: link.eventId, name: eventNameOf(link) },
    href: eventPagePath(link.url),
    decks: [...decks.values()].sort(newestFirst),
    talks: link.externalTalks.filter(({ linkedDeckId }) => !linkedDeckId),
  })
}

/** The names on a tab of the page of a community, and what it says of itself. */
const wordsOf = (
  { name, description }: Community,
  tab: CommunityTab,
  posters: readonly Pick<Poster, 'title'>[],
) => ({
  name: [name, ...(tab === 'links' ? posters : []).map(({ title }) => title)],
  text: description ? [description] : [],
})

/**
 * What the page may load. The cover of a slide elsewhere that has no small copy
 * comes from its own site.
 */
const communityPolicy = (
  contentBase: URL | null,
  gatherings: readonly CommunityLink[],
) =>
  homePagePolicy(contentBase).replace(
    "style-src 'unsafe-inline'",
    "style-src 'self'",
  ) +
  (gatherings.some(({ externalTalks }) => externalTalks.length > 0)
    ? ' https:'
    : '')

/**
 * What `/@handle` and the paths under it show when a community holds the
 * handle (docs/dev/f30-handles.md): the community's page and its tabs.
 * The talks of people the viewer muted or blocked are left out of the lists
 * and the counts (F30-AC38).
 */
export async function showCommunity<E extends { Bindings: Env }>(
  c: Context<E>,
  input: Readonly<{ communityId: string; path: HandlePath }>,
  unavailable: () => Response | Promise<Response>,
): Promise<Response> {
  const communityId = communityIdOf(input.communityId)
  const at = communityPathOf(input.path)
  if (communityId === null || at === null) return unavailable()
  if (at.kind === 'edit') return showCommunityEdit(c, communityId, unavailable)
  const url = new URL(c.req.url)
  const page =
    at.tab === 'followers' ? parsePeoplePage(url.searchParams.get('page')) : 1
  if (page === null) return unavailable()
  const database = c.env.DB
  const community = await findCommunity(database, communityId)
  if (!community) return unavailable()
  const viewer = (await currentOwner(c))?.userId ?? null
  const followersOf = { communityId, viewer }
  const [talks, followers, role, following, people] = await Promise.all([
    readCommunityTalks(database, communityId, viewer),
    countCommunityFollowers(database, followersOf),
    communityRole(database, communityId, viewer),
    viewer === null
      ? false
      : isFollowingCommunity(database, { userId: viewer, communityId }),
    at.tab === 'followers'
      ? listCommunityFollowers(database, {
          ...followersOf,
          limit: PEOPLE_PER_PAGE,
          offset: (page - 1) * PEOPLE_PER_PAGE,
        })
      : [],
  ])
  const lang = langOf(c)
  const linked =
    at.tab === 'links'
      ? await linkedDecks(
          database,
          talks.links.flatMap((link) =>
            link.externalTalks.flatMap((talk) =>
              talk.linkedDeckId ? [talk.linkedDeckId] : [],
            ),
          ),
          viewer,
        )
      : new Map<string, never>()
  const posters = talks.links
    .map((link) => gatheringPoster(link, linked))
    .filter(({ slides }) => slides.length > 0)
  const words = await readShownWords(
    c.env,
    afterAnswer(c),
    wordsOf(community, at.tab, posters),
    lang,
  )
  const view: CommunityTabView =
    at.tab === 'links'
      ? {
          kind: 'links',
          posters: (await withKeptSlides(c.env, posters, lang)).map((poster) =>
            posterInLanguage(poster, words),
          ),
        }
      : at.tab === 'slides'
        ? {
            kind: 'slides',
            slides: talks.slides,
            ...(await titlesOf(c.env, talks.slides, lang)),
          }
        : {
            kind: 'followers',
            list: communityFollowersFrame(
              {
                handle: community.handle,
                people,
                page,
                total: followers,
                reader: peopleReaderOf(viewer, viewer),
              },
              lang,
            ),
          }
  const contentBase = contentBaseOf(c.env)
  c.header('Link', alternateLinks(c.env.PUBLIC_ORIGIN, new URL(c.req.url)))
  c.header('Cache-Control', 'private, no-cache')
  c.header('Referrer-Policy', 'no-referrer')
  c.header(
    'Content-Security-Policy',
    communityPolicy(contentBase, at.tab === 'links' ? talks.links : []),
  )
  return c.html(
    await servicePage(
      c,
      communityPageTitle(community),
      communityPageBody(
        {
          community,
          reader: {
            role,
            follow: communityFollowFrame(
              {
                state: communityFollowState(viewer, following),
                handle: community.handle,
                name: shownWords(community.name, words),
                back: communityTabPath(community.handle, at.tab),
              },
              lang,
            ),
          },
          counts: {
            links:
              view.kind === 'links' ? view.posters.length : talks.links.length,
            slides: talks.slides.length,
            followers,
          },
          view,
          words,
        },
        lang,
      ),
      'wide',
      // Its name is on every tab, also on that without slides (F50-AC312).
      { translatedCovers: takesTranslatedCovers(c.env) },
    ),
  )
}
