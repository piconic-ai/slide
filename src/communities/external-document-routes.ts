import { defineHandler } from '../app/handler-routes'
import type { Context, Next } from 'hono'
import { relatedFrameSources } from '../share/x-post'
import { Hono } from 'hono'
import { currentOwner } from '../auth/owner-middleware'
import { contentBaseOf } from '../preview/config'
import { externalDocumentRelated } from './external-document-related-store'
import { communityTitleTranslation } from './handle-routes'
import { externalDocumentRelatedSection } from './external-document-related-page'
import { homePagePolicy } from '../decks/pages'
import { langOf } from '../site/lang'
import { readLinkCard } from '../links/link-card-store'
import { eventPagePath } from '../links/link-address'
import {
  externalDocumentKey,
  externalDocumentPath,
  DOCUMENT_PREFIX,
} from './external-document'
import { readExternalDocument } from './external-document-store'
import { servicePage } from '../site/service-page'
import { externalDocumentBody } from './external-document-page'
import { externalHttpUrl } from './external-talk-input'
import { documentPlayer } from './external-document-player-routes'
import { readClaimedDocument } from '../external-slides/viewer-store'
import {
  externalSharePath,
  parseExternalSharePath,
} from '../external-slides/share-path'
import { normalizedUrlOf } from '../links/normalize'
async function selectPlayer(
  document: NonNullable<Awaited<ReturnType<typeof readExternalDocument>>>,
  env: Env,
  contentBase: URL | null,
) {
  if (document.source) {
    return contentBase
      ? {
          kind: 'native' as const,
          url: document.source.embedPath,
          frameSource: "'self'",
        }
      : null
  }
  const url = await documentPlayer(document.registered, env)
  return url
    ? { kind: 'external' as const, url, frameSource: new URL(url).origin }
    : null
}

async function redirectClaimedDocument<E extends { Bindings: Env }>(
  c: Context<E>,
  key: string,
) {
  const claim = await readClaimedDocument(c.env.DB, key, normalizedUrlOf(key))
  if (claim.kind === 'unavailable') return c.notFound()
  if (claim.kind === 'public') {
    c.header('Cache-Control', 'private, no-store')
    return c.redirect(
      externalSharePath(claim.document.handle, claim.document.key),
      302,
    )
  }
  return null
}

/** How many meetings of one document are read for a community card (F45-AC50). */
const MAX_MEETING_CARDS = 10

export const externalDocumentRoutes = new Hono<{ Bindings: Env }>()
// The source owns the viewer query, so the footer changes language on /view.
externalDocumentRoutes.get(
  '/view',
  defineHandler((c) => {
    const to = c.req.query('to')
    if (!to || !to.startsWith('/') || to.startsWith('//')) return c.notFound()
    const target = URL.parse(to, c.req.url)
    if (!target || target.origin !== new URL(c.req.url).origin)
      return c.notFound()
    const path = target.pathname + target.search
    return (target.pathname.startsWith(DOCUMENT_PREFIX) &&
      externalDocumentKey(path.slice(DOCUMENT_PREFIX.length))) ||
      parseExternalSharePath(target.pathname, target.search)
      ? c.redirect(path)
      : c.notFound()
  }),
)

externalDocumentRoutes.get(
  '/view/*',
  defineHandler(
    async (c: Context<{ Bindings: Env }>, next: Next) => {
      const url = new URL(c.req.url)
      const rest = url.pathname.slice(DOCUMENT_PREFIX.length) + url.search
      const bare = rest.replace(/^https?:\/\//iu, '')
      if (bare === rest) return next()
      return externalDocumentKey(bare)
        ? c.redirect(externalDocumentPath(rest), 301)
        : c.notFound()
    },
    async (c) => {
      const url = new URL(c.req.url)
      const rest = url.pathname.slice(DOCUMENT_PREFIX.length) + url.search
      const key = externalDocumentKey(rest)
      if (!key) return c.notFound()
      const claimed = await redirectClaimedDocument(c, key)
      if (claimed) return claimed
      const viewer = (await currentOwner(c))?.userId ?? null
      const publicOrigin = c.env.PUBLIC_ORIGIN ?? url.origin
      const document = await readExternalDocument(
        c.env.DB,
        key,
        publicOrigin,
        viewer,
      )
      if (!document) return c.notFound()
      const { listings, source } = document
      const first = listings[0]
      if (!first) return c.notFound()
      const meetings = new Map<string, string>()
      const posts = new Set<string>()
      for (const listing of listings) {
        meetings.set(eventPagePath(listing.key), listing.meetingUrl)
        const post =
          listing.presenterPostUrl && externalHttpUrl(listing.presenterPostUrl)
        if (post) posts.add(post)
      }
      const contentBase = contentBaseOf(c.env)
      const [player, related] = await Promise.all([
        selectPlayer(document, c.env, contentBase),
        externalDocumentRelated(
          c.env.DB,
          normalizedUrlOf(document.registered.url),
          listings.map((listing) => listing.key),
          viewer,
          publicOrigin,
          source,
        ),
      ])
      for (const { href, label } of related.nativeMeetings) {
        if (!meetings.has(href)) meetings.set(href, label)
      }
      const meetingLinks = await Promise.all(
        [...meetings].map(async ([href, label], index) => {
          // Reading a page for its card is the heavy part of this page, so only
          // the first few meetings are asked; the rest stay plain links. A card
          // is an extra: a page that cannot be read leaves the plain link.
          const card =
            index < MAX_MEETING_CARDS && href.startsWith('/link/')
              ? await readLinkCard(c.env.DB, href.slice('/link/'.length)).catch(
                  () => null,
                )
              : null
          return card
            ? { href, label: card.label, community: card.community }
            : { href, label }
        }),
      )
      const lang = langOf(c)
      return c.html(
        await servicePage(
          c,
          first.title,
          externalDocumentBody(
            {
              sticky: {
                signedIn: viewer !== null,
                slide: url.pathname + url.search,
              },
              title: first.title,
              presenter: first.presenter,
              source: document.registered.url,
              player,
              meetings: meetingLinks,
              posts: [...posts],
              related: externalDocumentRelatedSection(
                related,
                contentBase,
                lang,
                await communityTitleTranslation(c.env, related.decks, lang),
              ),
            },
            lang,
          ),
          'wide',
          {
            pageClass: 'viewer',
            languageSwitchUrl: new URL(
              `/view?to=${encodeURIComponent(url.pathname + url.search)}`,
              url,
            ),
          },
        ),
        200,
        {
          'Cache-Control': 'no-store',
          'Content-Security-Policy':
            homePagePolicy(contentBase).replace(
              "style-src 'unsafe-inline'",
              "style-src 'self'",
            ) +
            (related.external.length ? ' https:' : '') +
            '; frame-src ' +
            relatedFrameSources(player?.frameSource ?? '', posts),
          'Referrer-Policy': 'no-referrer',
        },
      )
    },
  ),
)
