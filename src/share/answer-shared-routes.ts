import { listPresentedAt } from '../events/store'
import { routeOf } from '@/zero/shared'
import { launchAddress } from '../preview/launch-address'
import {
  parseExternalSharePath,
  externalSharePath,
} from '../external-slides/share-path'
import {
  readClaimedDocument,
  readOwnUnpublishedDocument,
} from '../external-slides/viewer-store'
import {
  showAuthorDocument,
  showOwnUnpublishedDocument,
} from '../external-slides/viewer-routes'
import { afterAnswer, type Later } from '../app/after-answer'
import type { Context } from 'hono'
import { getCookie } from 'hono/cookie'
import {
  communityPathOf,
  communityTitleTranslation,
  showCommunity,
  type HandlePath,
} from '../communities/handle-routes'
import { movedPath } from '../handles/moved'
import { resolveHandle, resolveProfileHandle } from '../handles/store'
import { contentBaseOf } from '../preview/config'
import { deploymentOrigin } from '../preview/origin'
import { articleFor } from '../articles/viewer-article-routes'
import { countPairs, listPairs, PAIRS_PER_PAGE } from '../citations/pair-store'
import { readViewerParts } from './viewer-parts-store'
import { viewerNames } from './viewer-event'
import { chooseOwnerView } from '../preview/owner-view'
import { readOwnerDeck, readVersionCard } from '../preview/owner-view-store'
import { issueLaunch } from '../preview/store'
import { readKeptTranslations } from '../translations/kept-store'
import { TRANSLATION_VERSION } from '../translations/prompt'
import { listTranslationCaps } from '../translations/list-translation-caps'
import { areAmong, keptPagesOf } from './kept-slides'
import { keptText, keptTextHash } from './kept-text'
import { parseTranslationLimits } from '../translations/limits'
import { parseStreamFlag, streamEnabledFor } from '../translations/stream-flag'
import { readTranslationAllowed } from '../translations/author-setting-store'
import { readShownWords } from '../translations/words-shared-routes'
import { previewImageUrl } from './cover'
import { firstPicture } from './first-picture'
import type { Handle } from './handle'
import {
  parseSharePath,
  sharePath,
  type CitationList,
  type SharePath,
} from './path'
import {
  followedLinkPage,
  followedLinkPolicy,
  UNAVAILABLE_POLICY,
  unavailablePage,
  type PreviewNotice,
  type UnavailableKind,
  viewerPage,
  viewerPolicy,
} from './pages'
import { listStickyNotesOfDeck } from '../sticky-notes/store'
import { viewerNoteOf } from '../sticky-notes/viewer-list'
import { currentOwner, readerLogin } from '../auth/owner-middleware'
import { OWNER_COOKIE, randomToken } from '../auth/owner-session'
import { homePagePolicy } from '../decks/pages'
import { servicePage } from '../site/service-page'
import { takesTranslatedCovers } from '../site/translated-covers-shared-routes'
import { PROFILE_DECKS_SHOWN } from './list-pages'
import {
  profileBody,
  profileTitle,
  type ProfileReader,
  type ProfileView,
} from './profile-page'
import {
  countPublicDecks,
  listProfileDecks,
  readHandleOwner,
  readSharedDeployment,
} from './store'
import type { FollowState, ViewerAuthorState } from '../follows/pages'
import {
  parsePeoplePage,
  PEOPLE_PER_PAGE,
  peopleReaderOf,
} from '../follows/people'
import { isFollowing, listPeople } from '../follows/store'
import { hasMuted } from '../mutes/store'
import { blockedBetween, hasBlocked } from '../blocks/store'
import { readProfile } from '../profile/store'
import { viewerAuthorOf } from './viewer-author'
import {
  countProfileFollows,
  listProfileCommunities,
  listRecentCommunityTalks,
} from '../profile/communities-store'
import { readSuspension } from '../publication/suspension-store'
import {
  alternateLinks,
  LANG_COOKIE,
  LANG_PARAM,
  type Lang,
  langOfTag,
} from '../site/i18n'
import { CONTENT_ORIGIN_HEADER } from '../offline/limits'
import { z } from 'zod'
import { recordFrom } from '../metrics/record-routes'
import { langOf } from '../site/lang'
import { firstEventOf, listedDeck } from '../site/listed-slide'
import { inLanguage, shownDeck } from '../site/shown-slide'
import type { CommunitiesList } from '../profile/community-frames'
import { readKeptCovers, readKeptSlides } from './kept-list-store'
import { linkedDecks } from '../communities/linked-decks-store'

export type ShareEnv = {
  Bindings: Env
  Variables: { framedBySelf?: boolean }
}

/**
 * The signed-in reader, whose mutes shape the lists on the page. A page made
 * for one reader is marked so that no shared cache keeps it.
 */
async function viewerId<E extends { Bindings: Env }>(c: Context<E>) {
  const owner = await currentOwner(c, { allowSuspended: true })
  if (owner) c.header('Cache-Control', 'private, no-cache')
  return owner?.userId ?? null
}

/** Only an active reader of another author's page can follow or mute. */
async function activeReader(
  database: D1Database,
  viewer: string | null,
  author: string,
) {
  if (viewer === null || viewer === author) return null
  return (await readSuspension(database, viewer)) ? null : viewer
}

async function followState(
  database: D1Database,
  reader: string,
  author: string,
): Promise<FollowState> {
  return (await isFollowing(database, { follower: reader, followee: author }))
    ? 'following'
    : 'can-follow'
}

async function profileFollow(
  database: D1Database,
  viewer: string | null,
  reader: string | null,
  author: string,
): Promise<FollowState | 'refused'> {
  if (viewer === null) return 'signed-out'
  if (reader === null) return 'none'
  const [muted, refused] = await Promise.all([
    hasMuted(database, { muter: reader, muted: author }),
    blockedBetween(database, reader, author),
  ])
  if (muted) return 'none'
  // Only the button says so; nothing tells the reader they were blocked.
  if (refused) return 'refused'
  return followState(database, reader, author)
}

async function profileReader(
  database: D1Database,
  viewer: string | null,
  reader: string | null,
  author: string,
): Promise<ProfileReader> {
  if (viewer === author) return { kind: 'owner' }
  const [follow, blocking, followedBack] = await Promise.all([
    profileFollow(database, viewer, reader, author),
    reader === null
      ? false
      : hasBlocked(database, { blocker: reader, blocked: author }),
    reader === null
      ? false
      : isFollowing(database, { follower: author, followee: reader }),
  ])
  // Only a reader who may follow the author is told the author follows them.
  const followsYou =
    followedBack && (follow === 'can-follow' || follow === 'following')
  return {
    kind: 'reader',
    follow,
    followsYou,
    block: reader === null ? 'none' : blocking ? 'blocking' : 'can-block',
  }
}

/**
 * The numbers of a profile's citation lists, as this reader sees them, and
 * the page of the list that is open, if one is.
 */
async function readCitationLists(
  database: D1Database,
  query: Readonly<{
    author: string
    viewer: string | null
    list: CitationList | null
    page: number
  }>,
) {
  const { author, viewer } = query
  const [citing, cited, rows] = await Promise.all([
    countPairs(database, { side: 'citing', author, viewer }),
    countPairs(database, { side: 'cited', author, viewer }),
    query.list === null
      ? []
      : listPairs(database, {
          side: query.list,
          author,
          viewer,
          limit: PAIRS_PER_PAGE,
          offset: (query.page - 1) * PAIRS_PER_PAGE,
        }),
  ])
  return { counts: { citing, cited }, rows }
}

type ProfileSlides = Pick<
  Extract<ProfileView, { kind: 'slides' }>,
  'decks' | 'presentedAt'
>
const NO_SLIDES: ProfileSlides = { decks: [], presentedAt: new Map() }

/** The slides of an author's profile, and where each was presented. */
async function readProfileSlides(
  database: D1Database,
  author: Readonly<{ userId: string; handle: Handle }>,
): Promise<ProfileSlides> {
  const [decks, presentedAt] = await Promise.all([
    listProfileDecks(database, author.handle, PROFILE_DECKS_SHOWN),
    listPresentedAt(database, author.userId),
  ])
  return { decks, presentedAt }
}

/** How many recent slides each community on the tab shows (D-53). */
const FOLLOWED_COMMUNITY_TALKS = 4

/**
 * One page of the communities an author follows or runs, with the newest
 * slides of each as this reader may see them (F31-AC8).
 */
async function readProfileCommunities(
  database: D1Database,
  query: Readonly<{ of: string; viewer: string | null; page: number }>,
) {
  const communities = await listProfileCommunities(database, {
    ...query,
    limit: PEOPLE_PER_PAGE,
    offset: (query.page - 1) * PEOPLE_PER_PAGE,
  })
  const talks = await listRecentCommunityTalks(database, {
    communityIds: communities.map((community) => community.id),
    viewer: query.viewer,
    each: FOLLOWED_COMMUNITY_TALKS,
  })
  return { communities, talks }
}

type ProfilePath = Extract<
  SharePath,
  { kind: 'profile' | 'people' | 'citations' | 'communities' }
>

const isProfilePath = (path: SharePath): path is ProfilePath =>
  path.kind === 'profile' ||
  path.kind === 'people' ||
  path.kind === 'citations' ||
  path.kind === 'communities'

async function profileTranslationCaps(env: Env, author: string) {
  const caps = listTranslationCaps(env.TRANSLATION_LIMITS)
  if (!caps) return
  return (await readTranslationAllowed(env.DB, author)) ? caps : undefined
}

/** What the slides of a profile know of their titles and covers in the language of the page. */
async function profileTitles(
  env: Env,
  later: Later,
  author: string,
  { decks, presentedAt }: Pick<ProfileSlides, 'decks' | 'presentedAt'>,
  lang: Lang,
) {
  // An author's slides that are not public have gatherings too.
  const name = decks.flatMap(
    ({ deckId }) => presentedAt.get(deckId)?.name ?? [],
  )
  const [translationCaps, kept, words] = await Promise.all([
    profileTranslationCaps(env, author),
    readKeptSlides(
      env,
      decks.map((deck) => ({
        ...shownDeck({ ...deck, authorName: null }),
        event: firstEventOf(presentedAt.get(deck.deckId)),
      })),
      lang,
    ),
    readShownWords(env, later, { name }, lang),
  ])
  return { translationCaps, kept, words }
}

/** The same for the communities that they follow or run, and their slides. */
async function communitiesKept(
  env: Env,
  later: Later,
  { communities, talks }: Pick<CommunitiesList, 'communities' | 'talks'>,
  lang: Lang,
) {
  const name = communities.map((community) => community.name)
  const [kept, words] = await Promise.all([
    readKeptSlides(
      env,
      [...talks.values()].flat().map((deck) => shownDeck(deck)),
      lang,
    ),
    readShownWords(env, later, { name }, lang),
  ])
  return { kept, words }
}

/**
 * An author's profile, open at their slides or at one of their lists of
 * people. The lists are public; a signed-in reader's mutes shape the lists
 * and the counts they see. Invalid page numbers get `unavailable`.
 */
async function showProfile<E extends { Bindings: Env }>(
  c: Context<E>,
  path: ProfilePath,
  userId: string,
  unavailable: () => Response | Promise<Response>,
) {
  const url = new URL(c.req.url)
  // Every list has pages; the slides have one.
  const page =
    path.kind === 'profile' ? 1 : parsePeoplePage(url.searchParams.get('page'))
  if (page === null) return unavailable()
  const database = c.env.DB
  const base = contentBaseOf(c.env)
  const viewer = await viewerId(c)
  // Who may follow and unfollow on this page: a reader who is not stopped.
  const active =
    viewer !== null && !(await readSuspension(database, viewer)) ? viewer : null
  const people = { of: userId, viewer }
  const [profile, slides, shown, reader, counts, listed, followed, cited] =
    await Promise.all([
      readProfile(database, userId),
      countPublicDecks(database, path.handle),
      path.kind === 'profile'
        ? readProfileSlides(database, { userId, handle: path.handle })
        : NO_SLIDES,
      profileReader(database, viewer, active, userId),
      countProfileFollows(database, people),
      path.kind === 'people'
        ? listPeople(database, {
            ...people,
            list: path.list,
            limit: PEOPLE_PER_PAGE,
            offset: (page - 1) * PEOPLE_PER_PAGE,
          })
        : null,
      path.kind === 'communities'
        ? readProfileCommunities(database, { ...people, page })
        : null,
      // The citations read nothing of the lists above, so they go out in
      // the same round trip instead of after it.
      readCitationLists(database, {
        author: userId,
        viewer,
        list: path.kind === 'citations' ? path.list : null,
        page,
      }),
    ])
  const lang = langOf(c)
  const later = afterAnswer(c)
  const citationPairs = async () => {
    const { rows } = cited
    const ids = rows.map((row) => row.deckId)
    const covers = rows.map(({ title, slug, deploymentId: id }) => ({
      title: title ?? slug,
      cover: { kind: 'deployment', id } as const,
    }))
    const [listed, translation, kept] = await Promise.all([
      linkedDecks(database, ids, viewer),
      communityTitleTranslation(c.env, rows, lang),
      readKeptSlides(c.env, covers, lang),
    ])
    const pairs = rows.flatMap((row) => {
      const deck = listed.get(row.deckId)
      if (!deck) return []
      const slide = inLanguage(listedDeck(deck), kept)
      return {
        row,
        slide,
        translation: translation?.titles.get(row.deploymentId),
      }
    })
    return { pairs, translationCaps: translation?.caps }
  }
  const view: ProfileView =
    path.kind === 'people'
      ? {
          kind: 'people',
          list: path.list,
          people: listed ?? [],
          page,
          reader: peopleReaderOf(viewer, active),
        }
      : path.kind === 'citations'
        ? {
            kind: 'citations',
            list: path.list,
            ...(await citationPairs()),
            page,
          }
        : followed !== null
          ? {
              kind: 'communities',
              ...followed,
              ...(await communitiesKept(c.env, later, followed, lang)),
              page,
              reader: peopleReaderOf(viewer, active),
            }
          : {
              kind: 'slides',
              ...shown,
              ...(await profileTitles(c.env, later, userId, shown, lang)),
            }
  c.header('Link', alternateLinks(c.env.PUBLIC_ORIGIN, url))
  // The browser may take its reader back to it as they left it (F53-AC12).
  c.header('Cache-Control', 'private, no-cache')
  c.header('Referrer-Policy', 'no-referrer')
  c.header(
    'Content-Security-Policy',
    homePagePolicy(base).replace(
      "style-src 'unsafe-inline'",
      "style-src 'self'",
    ),
  )
  return c.html(
    await servicePage(
      c,
      profileTitle(path.handle, view, lang),
      profileBody(
        {
          handle: path.handle,
          profile,
          counts: {
            slides,
            ...counts,
            ...cited.counts,
          },
        },
        view,
        reader,
        lang,
      ),
      'wide',
      {
        translatedCovers: takesTranslatedCovers(c.env, view.kind !== 'people'),
      },
    ),
  )
}

async function deckControls(
  database: D1Database,
  viewer: string | null,
  author: string,
): Promise<{ controls: ViewerAuthorState; followsYou: boolean }> {
  if (viewer === null) return { controls: 'signed-out', followsYou: false }
  const reader = await activeReader(database, viewer, author)
  if (reader === null) return { controls: 'none', followsYou: false }
  const [muted, follow, followsYou] = await Promise.all([
    hasMuted(database, { muter: reader, muted: author }),
    followState(database, reader, author),
    isFollowing(database, { follower: author, followee: reader }),
  ])
  return muted
    ? { controls: 'muted', followsYou: false }
    : { controls: follow, followsYou }
}

/** What a reader noted on the slides: nothing without anyone signed in. */
async function notesOf(
  database: D1Database,
  viewer: string | null,
  deckId: string,
) {
  if (viewer === null) return []
  const notes = await listStickyNotesOfDeck(database, {
    userId: viewer,
    deckId,
  })
  return notes.map(viewerNoteOf)
}

/** The canonical path, carrying the language the reader chose, if any. */
const withChosenLang = (path: string, chosen: string | undefined) =>
  chosen ? `${path}?${LANG_PARAM}=${chosen}` : path

const now = () => Math.floor(Date.now() / 1000)

type DeckPath = Extract<SharePath, { kind: 'deck' | 'page' }>
type SharedRead = Awaited<ReturnType<typeof readSharedDeployment>>

/**
 * What `Sec-Fetch-Dest` says of a load of the page itself. `empty` is one
 * too: the viewer's Service Worker asks for every move to a share URL with a
 * fetch of its own, which reaches the service as `empty` in every browser,
 * as a script's fetch does. The two cannot be told apart, and need not be:
 * the scripts of this origin are the service's own, and another site's
 * fetch does not carry the author's session.
 */
const PAGE_LOADS: ReadonlySet<string | undefined> = new Set([
  undefined,
  'document',
  'empty',
])

/**
 * Whether the request is the author opening the page to read it. The page
 * holds a one-time token, and making it writes a row, so a HEAD, a page
 * loaded ahead of time, and a request for something else (a frame, an image)
 * are answered as they are for readers.
 */
const readsADocument = (request: {
  method: string
  header(name: string): string | undefined
}) =>
  request.method === 'GET' &&
  request.header('Sec-Purpose') === undefined &&
  PAGE_LOADS.has(request.header('Sec-Fetch-Dest'))

/**
 * The viewer of slides only their author may open: a deck with no public
 * version, a paused one, or a version other than the public one, asked for
 * as `?v=<deployment>` by its author. Null for anyone else and for a deck
 * with nothing to show, so those are answered as every reader is. The
 * version in the address is not a secret and appears in no share URL; it
 * names a version, and it opens only for the author.
 */
async function showOwnerPreview<E extends { Bindings: Env }>(
  c: Context<E>,
  input: Readonly<{ path: DeckPath; owner: string | null; base: URL }>,
) {
  const { path, owner, base } = input
  if (
    owner === null ||
    !readsADocument(c.req) ||
    (await readHandleOwner(c.env.DB, path.handle)) !== owner
  )
    return null
  const url = new URL(c.req.url)
  const requested = z.uuid().safeParse(url.searchParams.get('v'))
  const asked = requested.success ? requested.data : null
  const deck = await readOwnerDeck(c.env.DB, {
    ownerUserId: owner,
    slug: path.slug,
    requested: asked,
  })
  if (!deck) return null
  // A version the address names that the deck does not have is not shown
  // as another one.
  if (asked && !deck.versions.some((version) => version.id === asked))
    return 'missing' as const
  const view = chooseOwnerView(deck.state.publication, deck.versions, asked)
  if (!view || view.kind === 'readers') return null
  const card = await readVersionCard(c.env.DB, deck.deckId, view.deploymentId)
  const token = await issueLaunch(c.env.DB, {
    deckId: deck.deckId,
    deploymentId: view.deploymentId,
    ownerUserId: owner,
    now: now(),
  })
  if (!card || !token) return null
  const origin = deploymentOrigin(base, view.deploymentId)
  const page = path.kind === 'page' ? path.page : null
  return {
    origin,
    deckId: deck.deckId,
    launch: { action: launchAddress(origin, langOf(c), page), token },
    card,
    colours: deck.colours,
    versionId: view.deploymentId,
    notice: {
      kind: view.kind,
      publish: {
        source: 'hosted',
        action: routeOf('POST /my/slides/:deck/publication', {
          params: { deck: path.slug },
        }),
        deploymentId: view.deploymentId,
        revision: deck.state.revision,
      },
    } satisfies PreviewNotice,
  }
}

/**
 * The version the viewer shows: the author's own, when only they may see it,
 * or the one readers see. Read from D1 on every view: the pointer decides
 * what readers see.
 */
async function versionShown<E extends { Bindings: Env }>(
  c: Context<E>,
  path: DeckPath,
  viewer: string | null,
  base: URL,
  firstRead: SharedRead | undefined,
) {
  const owned = await showOwnerPreview(c, { path, owner: viewer, base })
  // A version the address names that the deck does not have is shown as none.
  if (owned === 'missing') return { preview: null, shared: null }
  const shared = owned
    ? {
        id: owned.versionId,
        deckId: owned.deckId,
        ownerUserId: viewer ?? '',
        // The author's own preview is never translated, so this is not read.
        translationAllowed: true,
        colours: owned.colours,
        ...owned.card,
      }
    : firstRead === undefined
      ? await readSharedDeployment(c.env.DB, path.handle, path.slug)
      : firstRead
  return { preview: owned, shared }
}

/** As whom somebody has the article; see `articleFor`. */
const articleSeenBy = (isAuthor: boolean, isPreview: boolean) =>
  isPreview ? 'preview' : isAuthor ? 'author' : 'reader'

/**
 * The page whose image a viewer offers: none for an author-only version,
 * whose pages are not taken (only public versions are), so it offers its
 * cover.
 */
const pageTaken = (
  preview: Awaited<ReturnType<typeof versionShown>>['preview'],
  page: number | null,
) => (preview ? null : page)

/**
 * People and communities share handles: the table says whose page this is.
 * A community's page, the move from a handle an operator changed, or a
 * person's profile and lists are answered here; a deck's path is left to
 * the viewer.
 */
async function routeByHolder<E extends { Bindings: Env }>(
  c: Context<E>,
  path: HandlePath,
  url: URL,
  unavailable: (kind?: UnavailableKind) => Response | Promise<Response>,
): Promise<
  | Readonly<{ kind: 'answered'; response: Response }>
  | Readonly<{
      kind: 'deck'
      path: DeckPath
      firstRead: SharedRead | undefined
    }>
> {
  const profile = isProfilePath(path)
  // A public deployment joins the current account, so its handle cannot
  // belong to a community or be a redirect. Keep a miss (null) too. The
  // paths only a community answers (`/@club/slides`) are not looked up.
  let firstRead: SharedRead | undefined
  if (
    !profile &&
    communityPathOf(path) === null &&
    c.req.header('Sec-Fetch-Dest') !== 'iframe' &&
    getCookie(c, OWNER_COOKIE) === undefined
  ) {
    firstRead = await readSharedDeployment(c.env.DB, path.handle, path.slug)
    if (firstRead) return { kind: 'deck', path, firstRead }
  }
  const holder = profile
    ? await resolveProfileHandle(c.env.DB, path.handle)
    : await resolveHandle(c.env.DB, path.handle)
  const answered = async (response: Response | Promise<Response>) =>
    ({ kind: 'answered', response: await response }) as const
  if (holder.kind === 'moved')
    return answered(
      c.redirect(
        movedPath(url.pathname, url.search, path.handle, holder.handle),
        301,
      ),
    )
  if (holder.kind === 'community')
    return answered(
      showCommunity(c, { communityId: holder.communityId, path }, () =>
        unavailable(),
      ),
    )
  if (profile) {
    if (holder.kind !== 'author') return answered(unavailable('profile'))
    return answered(
      showProfile(c, path, holder.userId, () => unavailable('profile')),
    )
  }
  return { kind: 'deck', path, firstRead }
}

/**
 * Whether the viewer carries the band and the shell for offline reading
 * (F37): only the public view, never the author's own preview.
 */
/** The reader's view of public slides is translated when translation is on (F50). */
function translationOf(
  allowed: boolean,
  preview: unknown,
  setting: unknown,
  path: { handle: string; slug: string },
  flag: string,
) {
  if (!allowed || preview !== null) return null
  const limits = parseTranslationLimits(setting)
  if (limits.kind === 'off') return null
  return {
    endpoint: routeOf('POST /api/public/translations/:handle/:slug', {
      params: { handle: path.handle, slug: path.slug },
    }),
    caps: limits.caps,
    stream: streamEnabledFor(parseStreamFlag(flag), path.handle, path.slug),
  }
}

const offlineOf = (preview: unknown, contentBase: URL) =>
  preview === null ? { contentBase: contentBase.origin } : null

/** The headers of a viewer: its policy, and what keeps it to the one reader it is for. */
function setViewerHeaders<E extends { Bindings: Env }>(
  c: Context<E>,
  facts: Readonly<{
    contentOrigin: string
    base: URL
    preview: unknown
    links: readonly { href: string }[]
    notes: readonly unknown[]
    url: URL
  }>,
) {
  const { contentOrigin, base, preview, url } = facts
  c.header(
    'Content-Security-Policy',
    viewerPolicy(contentOrigin, base, preview !== null, false, facts.links),
  )
  // The page of a preview holds a one-time token, and shows slides not yet public.
  // Notes are for the one who wrote them.
  if (preview || facts.notes.length > 0)
    c.header('Cache-Control', 'private, no-store')
  if (preview) c.header('X-Robots-Tag', 'noindex')
  // The version a reader is shown, so a kept shell of another version, which
  // the viewer could not replace, is dropped (F37-AC21). Not for the author's
  // preview: it names no version, and a kept shell is dropped for it.
  if (offlineOf(preview, base)) c.header(CONTENT_ORIGIN_HEADER, contentOrigin)
  c.header('Link', alternateLinks(c.env.PUBLIC_ORIGIN, url))
}

/** Readers' views only: the author looking at their own slides is no use. */
function recordReaderOpen<E extends { Bindings: Env }>(
  c: Context<E>,
  shared: Readonly<{ deckId: string; ownerUserId: string }>,
  viewer: string | null,
  preview: boolean,
) {
  if (!preview && viewer !== shared.ownerUserId)
    recordFrom(c, {
      name: 'deck_opened',
      via: 'page',
      deckId: shared.deckId,
      referrer: c.req.header('Referer'),
    })
}

async function routeAuthorDocument<E extends { Bindings: Env }>(
  c: Context<E>,
  external: NonNullable<ReturnType<typeof parseExternalSharePath>>,
  url: URL,
  unavailable: () => Response | Promise<Response>,
) {
  const holder = await resolveHandle(c.env.DB, external.handle)
  if (holder.kind === 'moved')
    return c.redirect(
      '/@' +
        holder.handle +
        url.pathname.slice(url.pathname.indexOf('/', 1)) +
        url.search,
      301,
    )
  if (holder.kind === 'community') return unavailable()
  c.header('Vary', 'Sec-Fetch-Dest', { append: true })
  const viewer = await viewerId(c)
  const claim = await readClaimedDocument(
    c.env.DB,
    external.exact,
    external.normalized,
    external.handle,
  )
  if (claim.kind !== 'public' || claim.document.handle !== external.handle)
    return routeOwnUnpublished(c, external, url, viewer, unavailable)
  const canonical = externalSharePath(external.handle, claim.document.key)
  if (url.pathname + url.search !== canonical) return c.redirect(canonical, 301)
  return showAuthorDocument(c, claim.document, viewer)
}

/**
 * A slide readers cannot open: its author sees it with the band above
 * (F47-AC61); anyone else gets what an unpublished uploaded slide gives
 * (F47-AC46).
 */
async function routeOwnUnpublished<E extends { Bindings: Env }>(
  c: Context<E>,
  external: NonNullable<ReturnType<typeof parseExternalSharePath>>,
  url: URL,
  viewer: string | null,
  unavailable: () => Response | Promise<Response>,
) {
  const own =
    viewer &&
    (await readOwnUnpublishedDocument(c.env.DB, { ...external, owner: viewer }))
  if (!own) return unavailable()
  const canonical = externalSharePath(external.handle, own.document.key)
  if (url.pathname + url.search !== canonical) return c.redirect(canonical, 301)
  return showOwnUnpublishedDocument(c, own)
}

/**
 * Whether the reader told their language, or chose it here. A search engine tells
 * none, and is given the words of the author (F50-AC286).
 */
const tellsLanguage = (c: Context<ShareEnv>, url: URL) =>
  c.req.header('Accept-Language') !== undefined ||
  [url.searchParams.get(LANG_PARAM), getCookie(c, LANG_COOKIE)].some(
    (tag) => langOfTag(tag ?? undefined) !== undefined,
  )

/**
 * The language that pages of other slides in an article are shown in from the start, or
 * null for their own: also where its author lets nobody translate it (F50-AC316).
 */
const pagesLanguage = (
  c: Context<ShareEnv>,
  url: URL,
  lang: Lang,
  settings: ReturnType<typeof translationOf>,
) =>
  settings && takesTranslatedCovers(c.env) && tellsLanguage(c, url)
    ? lang
    : null

/**
 * How the page is translated, with what is kept of its title and description
 * (F50-AC285). Where that cannot be read, the browser asks as for one not kept.
 */
async function viewerTranslation(
  c: Context<ShareEnv>,
  url: URL,
  target: Lang,
  shared: Readonly<{
    id: string
    deckId: string
    title: string | null
    description: string | null
    coverPath: string | null
  }>,
  /** The page that is opened; null for the first. */
  page: number | null,
  translation: ReturnType<typeof translationOf>,
) {
  if (!translation) return null
  const asked = { target, caps: translation.caps }
  const opened = page ?? 1
  const words = [shared.title, shared.description]
  const hashes = await Promise.all(
    words.map((text) => keptTextHash(text, asked)),
  )
  const isTold = tellsLanguage(c, url)
  const [{ texts, slides, opened: said }, pictures] = await Promise.all([
    readKeptTranslations(c.env.DB, {
      deckId: shared.deckId,
      deploymentId: shared.id,
      hashes: hashes.filter((hash) => hash !== null),
      // The viewer reads two pages ahead of the one on the screen (F50-AC198).
      pages: [opened, opened + 2],
      target,
      version: TRANSLATION_VERSION,
    }).catch((): Awaited<ReturnType<typeof readKeptTranslations>> => ({
      texts: new Map(),
      slides: new Map(),
      opened: [],
    })),
    isTold && opened === 1 && shared.coverPath === null
      ? readKeptCovers(
          c.env,
          [{ title: shared.title, deploymentId: shared.id }],
          target,
        )
      : null,
  ])
  const keptPages = isTold ? keptPagesOf(slides) : {}
  // Its words may be too many to come with the page.
  const opensTranslated = areAmong(keptPages, said, slides)
  const [title, description] = await Promise.all(
    words.map(async (text) => {
      const found = await keptText(text, { ...asked, kept: texts })
      return isTold || found?.kind !== 'translated' ? found : null
    }),
  )
  return {
    ...translation,
    keptPages,
    opensTranslated,
    // The slides are in it from the first that is seen of them (F50-AC301).
    pictured: opensTranslated && pictures?.covers.size ? target : undefined,
    kept: { title: title ?? null, description: description ?? null },
  }
}

/** What stands around the slides, with the names that are kept for their reader. */
async function viewerParts(
  c: Context<ShareEnv>,
  deck: Parameters<typeof readViewerParts>[1],
  lang: Lang,
  /** An author who looks at slides ahead sees all of the page in its own words. */
  isPreview: boolean,
) {
  const parts = await readViewerParts(c.env.DB, deck)
  const name = isPreview ? [] : viewerNames(parts.links, parts.events)
  const words = await readShownWords(c.env, afterAnswer(c), { name }, lang)
  return { ...parts, words }
}

/**
 * Every path under `/@`, however spelled, is answered here: the viewer, a
 * redirect to the canonical spelling, or the one unavailable page.
 */
export async function answerShare(c: Context<ShareEnv>) {
  const raw = new URL(c.req.url).pathname
  // Readers revalidate, so a stop or replacement shows on the next visit.
  c.header('Cache-Control', 'no-cache')
  const lang = langOf(c)
  const url = new URL(c.req.url)
  const unavailable = (kind?: UnavailableKind) => {
    c.header('Content-Security-Policy', UNAVAILABLE_POLICY)
    c.header('X-Robots-Tag', 'noindex')
    return c.html(unavailablePage(c, kind), 404)
  }
  const external = parseExternalSharePath(raw, url.search)
  if (external) {
    return routeAuthorDocument(c, external, url, unavailable)
  }
  const parsed = parseSharePath(raw)
  // A chosen language survives the move to the canonical spelling, for
  // clients that keep no cookie.
  const chosen = langOfTag(url.searchParams.get(LANG_PARAM) ?? undefined)
  if (parsed.kind === 'redirect')
    return c.redirect(withChosenLang(parsed.path, chosen), 301)
  if (parsed.kind === 'invalid') return unavailable()
  const routed = await routeByHolder(c, parsed, url, unavailable)
  if (routed.kind === 'answered') return routed.response
  const { path } = routed
  // A deck's link to another deck loads in the deck's own frame.
  c.header('Vary', 'Sec-Fetch-Dest', { append: true })
  if (c.req.header('Sec-Fetch-Dest') === 'iframe') {
    const nonce = randomToken()
    c.header('Content-Security-Policy', followedLinkPolicy(nonce))
    c.header('X-Robots-Tag', 'noindex')
    c.set('framedBySelf', true)
    return c.html(followedLinkPage(nonce))
  }
  const base = contentBaseOf(c.env)
  if (!base) return unavailable()
  const viewer = await viewerId(c)
  const { preview, shared } = await versionShown(
    c,
    path,
    viewer,
    base,
    routed.firstRead,
  )
  if (!shared) return unavailable()
  const contentOrigin = deploymentOrigin(base, shared.id)
  const page = path.kind === 'page' ? path.page : null
  const settings = translationOf(
    shared.translationAllowed,
    preview,
    c.env.TRANSLATION_LIMITS,
    path,
    c.env.TRANSLATION_STREAM,
  )
  const [relation, parts, article, notes, translation] = await Promise.all([
    deckControls(c.env.DB, viewer, shared.ownerUserId),
    // Whoever may open this page may read the links: it is public, or it is
    // the author's own preview.
    viewerParts(c, shared, lang, preview !== null),
    articleFor(
      c,
      {
        deckId: shared.deckId,
        handle: path.handle,
        slug: path.slug,
        version: shared,
        seenBy: articleSeenBy(viewer === shared.ownerUserId, preview !== null),
      },
      base,
      pagesLanguage(c, url, lang, settings),
    ),
    // An unpublished version has none: a note is stuck on what readers see.
    preview ? [] : notesOf(c.env.DB, viewer, shared.deckId),
    viewerTranslation(c, url, lang, shared, page, settings),
  ])
  const { author, links, events, words } = parts
  setViewerHeaders(c, { contentOrigin, base, preview, links, notes, url })
  recordReaderOpen(c, shared, viewer, preview !== null)
  return c.html(
    viewerPage(
      c,
      {
        handle: path.handle,
        slug: path.slug,
        title: shared.title,
        description: shared.description,
        colours: shared.colours,
        imageUrl: new URL(
          previewImageUrl(base, shared, pageTaken(preview, page)),
          c.env.PUBLIC_ORIGIN,
        ).href,
        shareUrl: new URL(
          sharePath(path.handle, path.slug, page ?? undefined),
          c.env.PUBLIC_ORIGIN,
        ).href,
        // Decks that page by number read it from the fragment.
        contentUrl:
          page === null ? `${contentOrigin}/` : `${contentOrigin}/#${page}`,
        firstPicture: firstPicture(shared, {
          page,
          isPreview: preview !== null,
          isLedHere: c.req.header('Sec-Fetch-Site') === 'same-origin',
          language: translation?.pictured,
        }),
        launch: preview?.launch ?? null,
        preview: preview?.notice ?? null,
        ...relation,
        // Only the author's own session gets the way to editing.
        editPath:
          viewer === shared.ownerUserId
            ? routeOf('GET /my/slides/:deck', { params: { deck: path.slug } })
            : null,
        author: viewerAuthorOf(path.handle, author),
        listsVersion: shared.id,
        listCaps: listTranslationCaps(c.env.TRANSLATION_LIMITS),
        translatedCovers: takesTranslatedCovers(c.env),
        links,
        events,
        words,
        article,
        articlePreview: null,
        translation,
        coverFace: null,
        offline: offlineOf(preview, base),
        reader: await readerLogin(c),
        notes,
      },
      lang,
    ),
  )
}
