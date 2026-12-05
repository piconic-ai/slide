import { html } from 'hono/html'
import type { Child } from 'hono/jsx'
import { articleFor } from '../articles/viewer-article-routes'
import { viewerArticleSection } from '../articles/viewer-article'
import type { Context } from 'hono'
import { externalDocumentBody } from '../communities/external-document-page'
import { documentPlayer } from '../communities/external-document-player-routes'
import { homePagePolicy } from '../decks/pages'
import { listViewerLinks } from '../share/viewer-parts-store'
import { contentBaseOf } from '../preview/config'
import { ownershipDisputePath } from './notice'
import { externalCoverHead } from './cover-routes'
import { externalSharePath } from './share-path'
import { langOf } from '../site/lang'
import { servicePage } from '../site/service-page'
import type { readClaimedDocument } from './viewer-store'

type Document = Extract<
  Awaited<ReturnType<typeof readClaimedDocument>>,
  { kind: 'public' }
>['document']

export async function showAuthorDocument<E extends { Bindings: Env }>(
  c: Context<E>,
  doc: Document,
  viewer: string | null,
) {
  const canonical = externalSharePath(doc.handle, doc.key)
  const [head, article] = await Promise.all([
    externalCoverHead(c.env, doc),
    articleFor(
      c,
      {
        deckId: doc.id,
        handle: doc.handle,
        slug: doc.slug,
        version: null,
        seenByAuthor: viewer === doc.owner,
      },
      contentBaseOf(c.env),
    ),
  ])
  return externalDocumentPage(c, doc, {
    head,
    editPath:
      viewer === doc.owner
        ? '/my/slides/' + encodeURIComponent(doc.slug)
        : undefined,
    disputePath:
      viewer === doc.owner ? undefined : ownershipDisputePath(doc.id),
    article: viewerArticleSection(article, langOf(c)),
    shareUrl: new URL(canonical, c.env.PUBLIC_ORIGIN).href,
    languageSwitchUrl: new URL(
      '/view?to=' + encodeURIComponent(canonical),
      c.req.url,
    ),
  })
}

export async function externalDocumentPage<E extends { Bindings: Env }>(
  c: Context<E>,
  doc: Document,
  view: {
    article: Child
    editPath?: string
    disputePath?: string
    ownerSlidePreview?: boolean
    previewBand?: Child
    head?: Awaited<ReturnType<typeof externalCoverHead>>
    shareUrl?: string
    languageSwitchUrl?: URL
  },
) {
  const lang = langOf(c)
  const [links, playerUrl] = await Promise.all([
    listViewerLinks(c.env.DB, doc.id),
    (doc.visible || view.ownerSlidePreview) && !doc.refusal
      ? documentPlayer({ url: doc.source, playerUrl: null }, c.env)
      : null,
  ])
  const player = playerUrl
    ? { kind: 'external' as const, url: playerUrl }
    : null
  const body = externalDocumentBody(
    {
      title: doc.title,
      description: doc.description,
      editPath: view.editPath,
      disputePath: view.disputePath,
      presenter: '@' + doc.handle,
      source: doc.source,
      refused: !!doc.refusal,
      player,
      links: links.map((link) => ({
        href: link.href,
        label: link.title ?? link.href,
        pagePath: link.pagePath,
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
      head: html`${view.head ?? ''}${doc.description ? html`<meta name="description" content="${doc.description}" /><meta property="og:description" content="${doc.description}" />` : ''}`,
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
