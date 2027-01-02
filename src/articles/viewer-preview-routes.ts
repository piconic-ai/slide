import { routeOf } from '@/zero/shared'
import { launchAddress } from '../preview/launch-address'
import { issueLaunch } from '../preview/store'
import { raw } from 'hono/html'
import { externalDocumentPage } from '../external-slides/viewer-routes'
import { ownDocumentForPreview } from '../external-slides/viewer-store'
import type { Context } from 'hono'
import type { Owner } from '../auth/owner-session'
import { resolveDeck } from '../decks/store'
import { deckSlugSchema, type DeckSlug } from '../decks/deck-id'
import { readNewestVersion, resolveEmbeds } from './embed-store'
import { viewerArticleSection } from './viewer-article'
import { embeddedPages, parseArticle, renderArticle } from './markdown'
import { contentBaseOf } from '../preview/config'
import { deploymentOrigin } from '../preview/origin'
import { readVersionCard } from '../preview/owner-view-store'
import { handleSchema, type Handle } from '../share/handle'
import { coverUrl, previewImageUrl } from '../share/cover'
import {
  articlePreviewBand,
  UNAVAILABLE_POLICY,
  viewerPage,
  viewerPolicy,
  unavailablePage,
} from '../share/pages'
import { sharePath } from '../share/path'
import { readHandle, readSharedDeployment } from '../share/store'
import { readViewerParts } from '../share/viewer-parts-store'
import { alternateLinks } from '../site/i18n'
import { readColours } from '../decks/colours-store'
import { coloursOf } from '../decks/slide-colours'
import { langOf } from '../site/lang'

type Deck = Readonly<{ id: string; slug: string }>

type PreviewEnv = { Bindings: Env; Variables: { owner: Owner } }

async function versionOf(
  database: D1Database,
  deck: Deck,
  handle: Handle,
  slug: DeckSlug,
) {
  const shared = await readSharedDeployment(database, handle, slug)
  if (shared) return { version: shared, public: true as const }
  const newest = await readNewestVersion(database, deck.id)
  const card = newest
    ? await readVersionCard(database, deck.id, newest.id)
    : null
  return { version: newest && { ...newest, ...card }, public: false as const }
}

type Version = NonNullable<Awaited<ReturnType<typeof versionOf>>['version']>

// Each unpublished preview gets a single-use ticket for the author.
// Without a ready version, show the deck name without issuing a ticket.
async function previewStage(
  c: Context<PreviewEnv>,
  deck: Deck,
  owner: Owner,
  version: Version | null,
  isPublic: boolean,
  base: URL,
) {
  if (!version)
    return {
      contentOrigin: base.origin,
      launch: null,
      coverFace: { imageUrl: null },
    }
  const contentOrigin = deploymentOrigin(base, version.id)
  if (isPublic) return { contentOrigin, launch: null, coverFace: null }
  const token = await issueLaunch(c.env.DB, {
    deckId: deck.id,
    deploymentId: version.id,
    ownerUserId: owner.userId,
    now: Math.floor(Date.now() / 1000),
  })
  if (!token) {
    const current = await resolveDeck(c.env.DB, owner.userId, deck.slug)
    if (!current || current.deleted || current.id !== deck.id) return null
    return {
      contentOrigin,
      launch: null,
      coverFace: {
        imageUrl: coverUrl(base, version.id, version.coverPath ?? null),
      },
    }
  }
  return {
    contentOrigin,
    launch: { action: launchAddress(contentOrigin, langOf(c)), token },
    coverFace: null,
  }
}

/** The image a service shows for these slides, for the page's head. */
const imageOf = (version: Version | null, base: URL, origin: string) =>
  new URL(
    version
      ? previewImageUrl(base, version, null)
      : routeOf('GET /covers/:file', { params: { file: 'none.jpg' } }),
    origin,
  ).href

export async function showViewerPreview(
  c: Context<PreviewEnv>,
  deck: Deck,
  owner: Owner,
  body: string,
  /** The revision the text was written on, for the way back. */
  known: number | null,
) {
  const external = await ownDocumentForPreview(c.env.DB, deck.id, owner.userId)
  if (external) {
    c.header('X-Robots-Tag', 'noindex')
    return externalDocumentPage(c, external, {
      article: raw(await renderArticlePane(c, deck, owner, body)),
      previewBand: articlePreviewBand(
        {
          action: routeOf('POST /my/slides/:deck/article', {
            params: { deck: deck.slug },
          }),
          body,
          revision: known,
        },
        langOf(c),
      ),
    })
  }
  const lang = langOf(c)
  const base = contentBaseOf(c.env)
  const handle = handleSchema.safeParse(
    await readHandle(c.env.DB, owner.userId),
  )
  const slug = deckSlugSchema.parse(deck.slug)
  if (!base || !handle.success) {
    c.header('Content-Security-Policy', UNAVAILABLE_POLICY)
    return c.html(unavailablePage(c), 404)
  }
  const { version, public: isPublic } = await versionOf(
    c.env.DB,
    deck,
    handle.data,
    slug,
  )
  const parsed = parseArticle(body)
  const [embeds, colours, parts] = await Promise.all([
    resolveEmbeds(c.env.DB, {
      pages: embeddedPages(parsed, c.env.PUBLIC_ORIGIN),
      own: {
        audience: 'author',
        handle: handle.data,
        slug,
        previewVersion: version ?? null,
      },
      contentBase: base,
    }),
    readColours(c.env.DB, deck.id),
    version
      ? readViewerParts(c.env.DB, {
          deckId: deck.id,
          ownerUserId: owner.userId,
        })
      : null,
  ])
  const stage = await previewStage(c, deck, owner, version, isPublic, base)
  if (!stage) {
    c.header('Content-Security-Policy', UNAVAILABLE_POLICY)
    return c.html(unavailablePage(c), 404)
  }
  const { contentOrigin, launch, coverFace } = stage
  c.header(
    'Content-Security-Policy',
    viewerPolicy(contentOrigin, base, Boolean(launch), true, parts?.links),
  )
  c.header('Cache-Control', 'private, no-store')
  c.header('X-Robots-Tag', 'noindex')
  c.header('Link', alternateLinks(c.env.PUBLIC_ORIGIN, new URL(c.req.url)))
  return c.html(
    viewerPage(
      c,
      {
        handle: handle.data,
        slug,
        title: version?.title ?? null,
        description: version?.description ?? null,
        colours: colours ?? coloursOf(deck.id),
        imageUrl: imageOf(version ?? null, base, c.env.PUBLIC_ORIGIN),
        shareUrl: new URL(sharePath(handle.data, slug), c.env.PUBLIC_ORIGIN)
          .href,
        contentUrl: `${contentOrigin}/`,
        firstPicture: null,
        launch,
        preview: null,
        articlePreview: {
          action: routeOf('POST /my/slides/:deck/article', {
            params: { deck: deck.slug },
          }),
          body,
          revision: known,
        },
        translation: null,
        coverFace,
        offline: null,
        controls: 'none',
        reader: owner.login,
        editPath: null,
        author: {
          name: parts?.author?.name ?? null,
          avatarUrl: parts?.author?.avatarUrl ?? null,
        },
        listsVersion: version?.id ?? null,
        links: parts?.links ?? [],
        events: parts?.events ?? [],
        // What readers will see: published, so no tag for a draft.
        article: {
          html: renderArticle(parsed, {
            origin: c.env.PUBLIC_ORIGIN,
            embeds,
            lang,
          }),
          status: 'published',
        },
        notes: [],
      },
      lang,
    ),
  )
}

/**
 * The article as the viewer draws it, without the slides or the side column:
 * the same section (`viewerArticleSection`) the viewer and the preview use,
 * made from the text sent. The editing page shows it beside the box, and the
 * client only puts this HTML in; it never reads Markdown. Reads only.
 */
export async function renderArticlePane(
  c: Context<PreviewEnv>,
  deck: Deck,
  owner: Owner,
  body: string,
): Promise<string> {
  const lang = langOf(c)
  const base = contentBaseOf(c.env)
  const handle = handleSchema.safeParse(
    await readHandle(c.env.DB, owner.userId),
  )
  const parsed = parseArticle(body)
  const found =
    base && handle.success
      ? await versionOf(
          c.env.DB,
          deck,
          handle.data,
          deckSlugSchema.parse(deck.slug),
        )
      : null
  const embeds =
    base && handle.success
      ? await resolveEmbeds(c.env.DB, {
          pages: embeddedPages(parsed, c.env.PUBLIC_ORIGIN),
          own: {
            audience: 'author',
            handle: handle.data,
            slug: deck.slug,
            previewVersion: found?.version ?? null,
          },
          contentBase: base,
        })
      : new Map()
  return String(
    viewerArticleSection(
      {
        html: renderArticle(parsed, {
          origin: c.env.PUBLIC_ORIGIN,
          embeds,
          lang,
        }),
        status: 'published',
      },
      lang,
    ),
  )
}
