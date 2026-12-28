import { routeOf } from '@/zero/shared'
import { html } from 'hono/html'
import type { Child } from 'hono/jsx'
import { articleFor } from '../articles/viewer-article-routes'
import { viewerArticleSection } from '../articles/viewer-article'
import type { Context } from 'hono'
import { readerLogin } from '../auth/owner-middleware'
import {
  externalDocumentBody,
  type DocumentNotes,
} from '../communities/external-document-page'
import { documentPlayer } from '../communities/external-document-player-routes'
import { homePagePolicy } from '../decks/pages'
import { publicationAction } from '../publication/panel'
import { authorBand } from '../share/pages'
import { viewerAuthorOf } from '../share/viewer-author'
import { readProfile } from '../profile/store'
import { deckColours } from '../decks/chosen-colours'
import { listDeckEvents } from '../events/store'
import { linkLabelOf } from '../links/link'
import {
  listLinksWithCommunities,
  listViewerLinks,
} from '../share/viewer-parts-store'
import { contentBaseOf } from '../preview/config'
import { ownershipDisputePath } from './notice'
import { externalCoverHead } from './cover-routes'
import { externalSharePath } from './share-path'
import { langOf } from '../site/lang'
import { SERVICE_NAME } from '../site/service'
import { servicePage } from '../site/service-page'
import { viewerNotesOn } from '../sticky-notes/store'
import type {
  readClaimedDocument,
  readOwnUnpublishedDocument,
} from './viewer-store'

type Document = Extract<
  Awaited<ReturnType<typeof readClaimedDocument>>,
  { kind: 'public' }
>['document']

type Unpublished = NonNullable<
  Awaited<ReturnType<typeof readOwnUnpublishedDocument>>
>

/**
 * The author's own draft or paused slide at its address (F47-AC61): the
 * viewer readers get, with the band an uploaded slide's author sees above
 * it. It is private: it offers nothing to share (F02-AC21), names no card
 * for a shared link and reads
 * nothing from the source.
 */
export async function showOwnUnpublishedDocument<E extends { Bindings: Env }>(
  c: Context<E>,
  own: Unpublished,
) {
  const { document: doc, state } = own
  const lang = langOf(c)
  const canonical = externalSharePath(doc.handle, doc.key)
  const editPath = routeOf('GET /my/slides/:deck', {
    params: { deck: doc.slug },
  })
  const article = await articleFor(
    c,
    {
      deckId: doc.id,
      handle: doc.handle,
      slug: doc.slug,
      version: null,
      seenByAuthor: true,
    },
    contentBaseOf(c.env),
  )
  c.header('X-Robots-Tag', 'noindex')
  return externalDocumentPage(c, doc, {
    editPath,
    ownerSlidePreview: true,
    previewBand: authorBand(
      {
        kind: state,
        publish: {
          source: 'external',
          action: publicationAction(encodeURIComponent(doc.slug)),
          revision: doc.revision,
        },
      },
      lang,
    ),
    article: viewerArticleSection(article, lang),
    languageSwitchUrl: new URL(
      routeOf('GET /view', { query: { to: canonical } }),
      c.req.url,
    ),
  })
}

export async function showAuthorDocument<E extends { Bindings: Env }>(
  c: Context<E>,
  shown: Document,
  viewer: string | null,
) {
  const canonical = externalSharePath(shown.handle, shown.key)
  const shareUrl = new URL(canonical, c.env.PUBLIC_ORIGIN).href
  const [{ head: cover, doc }, article, notes, reader] = await Promise.all([
    externalCoverHead(c.env, shown),
    articleFor(
      c,
      {
        deckId: shown.id,
        handle: shown.handle,
        slug: shown.slug,
        version: null,
        seenByAuthor: viewer === shown.owner,
      },
      contentBaseOf(c.env),
    ),
    viewerNotesOn(c.env.DB, viewer, shown.source),
    readerLogin(c),
  ])
  // The card a shared link shows, as for a hosted slide (F47-AC42); the
  // description tags come with the page itself.
  const head = html`${cover}<link rel="canonical" href="${shareUrl}" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="${SERVICE_NAME}" />
    <meta property="og:title" content="${doc.title}" />
    <meta property="og:url" content="${shareUrl}" />`
  return externalDocumentPage(c, doc, {
    head,
    sticky: { slide: canonical, reader, notes },
    editPath:
      viewer === doc.owner
        ? routeOf('GET /my/slides/:deck', { params: { deck: doc.slug } })
        : undefined,
    disputePath:
      viewer === doc.owner ? undefined : ownershipDisputePath(doc.id),
    article: viewerArticleSection(article, langOf(c)),
    shareUrl,
    languageSwitchUrl: new URL(
      routeOf('GET /view', { query: { to: canonical } }),
      c.req.url,
    ),
  })
}

export async function externalDocumentPage<E extends { Bindings: Env }>(
  c: Context<E>,
  doc: Document,
  view: {
    sticky?: DocumentNotes
    article: Child
    editPath?: string
    disputePath?: string
    ownerSlidePreview?: boolean
    previewBand?: Child
    head?: ReturnType<typeof html>
    shareUrl?: string
    languageSwitchUrl?: URL
  },
) {
  const lang = langOf(c)
  const [author, links, events, playerUrl] = await Promise.all([
    readProfile(c.env.DB, doc.owner),
    listViewerLinks(c.env.DB, doc.id),
    listDeckEvents(c.env.DB, doc.id),
    (doc.visible || view.ownerSlidePreview) && !doc.refusal
      ? documentPlayer({ url: doc.source, playerUrl: null }, c.env)
      : null,
  ])
  const viewerLinks = await listLinksWithCommunities(c.env.DB, links, events)
  const player = playerUrl
    ? { kind: 'external' as const, url: playerUrl }
    : null
  const body = externalDocumentBody(
    {
      sticky: view.sticky,
      title: doc.title,
      description: doc.description,
      editPath: view.editPath,
      disputePath: view.disputePath,
      author: viewerAuthorOf(doc.handle, author),
      source: doc.source,
      refused: !!doc.refusal,
      player,
      links: viewerLinks.map((link) => ({
        href: link.href,
        // A card shows the site name for a link with no title (F45-AC45);
        // the plain link shows the address.
        label:
          link.community && link.pagePath
            ? linkLabelOf(link)
            : (link.title ?? link.href),
        pagePath: link.pagePath,
        community: link.community,
      })),
      meetings: [],
      posts: [],
      article: view.article,
      previewBand: view.previewBand,
      cover: !doc.visible && !view.ownerSlidePreview,
      related: null,
      shareUrl: view.shareUrl,
    },
    lang,
  )
  return c.html(
    await servicePage(c, doc.title, body, 'wide', {
      pageClass: 'viewer',
      // The address tells it apart, as on the posters.
      colours: deckColours({ id: doc.key, colours: doc.colours }),
      upload: 'none',
      opened: 'slide',
      hasNotes: Boolean(view.sticky?.notes?.length),
      head: html`${view.head ?? ''}${
        doc.description
          ? html`<meta name="description" content="${doc.description}" />
              <meta property="og:description" content="${doc.description}" />`
          : ''
      }`,
      languageSwitchUrl: view.languageSwitchUrl,
    }),
    200,
    {
      'Content-Security-Policy':
        homePagePolicy(contentBaseOf(c.env)).replace(
          "style-src 'unsafe-inline'",
          "style-src 'self'",
        ) +
        '; frame-src ' +
        (player ? new URL(player.url).origin : "'none'"),
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'private, no-store',
    },
  )
}
