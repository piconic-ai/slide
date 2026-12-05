import { articleFor } from '../articles/viewer-article-routes'
import { viewerArticleSection } from '../articles/viewer-article'
import type { Context } from 'hono'
import { externalDocumentBody } from '../communities/external-document-page'
import { documentPlayer } from '../communities/external-document-player-routes'
import { homePagePolicy } from '../decks/pages'
import { listLinks } from '../links/store'
import { contentBaseOf } from '../preview/config'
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
  const [head, links, playerUrl, article] = await Promise.all([
    externalCoverHead(c.env, doc),
    listLinks(c.env.DB, doc.id),
    doc.refusal
      ? null
      : documentPlayer({ url: doc.source, playerUrl: null }, c.env),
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
  const player = playerUrl
    ? { kind: 'external' as const, url: playerUrl }
    : null
  const lang = langOf(c)
  const body = externalDocumentBody(
    {
      title: doc.title,
      presenter: '@' + doc.handle,
      source: doc.source,
      refused: !!doc.refusal,
      player,
      links: links.map((link) => ({
        href: link.href,
        label: link.title ?? link.href,
      })),
      meetings: [],
      posts: [],
      article: viewerArticleSection(article, lang),
      related: null,
      shareUrl: new URL(
        externalSharePath(doc.handle, doc.key),
        c.env.PUBLIC_ORIGIN,
      ).href,
    },
    lang,
  )
  return c.html(
    await servicePage(c, doc.title, body, 'wide', {
      pageClass: 'viewer',
      head,
      languageSwitchUrl: new URL(
        '/view?to=' +
          encodeURIComponent(externalSharePath(doc.handle, doc.key)),
        c.req.url,
      ),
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
