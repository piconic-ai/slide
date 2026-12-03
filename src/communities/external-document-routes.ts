import { relatedFrameSources } from '../share/x-post'
import { Hono } from 'hono'
import { currentOwner } from '../auth/owner-middleware'
import { contentBaseOf } from '../preview/config'
import { externalDocumentRelated } from './external-document-related-store'
import { externalDocumentRelatedSection } from './external-document-related-page'
import { homePagePolicy } from '../decks/pages'
import { langOf } from '../site/lang'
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
import { playerForTalk } from './external-player'
import {
  discoverExternalPlayer,
  resolveSpeakerDeckPlayer,
} from './external-oembed-client'
import { externalHtmlSource, speakerDeckDocument } from './external-viewer'

async function documentPlayer(
  talk: { url: string; playerUrl: string | null },
  env: Env,
) {
  const stored = playerForTalk(talk.url, talk.playerUrl)
  if (stored) return stored
  const speakerDeck = speakerDeckDocument(talk.url)
  if (speakerDeck) return resolveSpeakerDeckPlayer(speakerDeck)
  const source = externalHtmlSource(
    talk.url,
    env.PUBLIC_ORIGIN,
    env.CONTENT_ORIGIN,
  )
  if (!source || process.env.NODE_ENV !== 'production') return null
  const discovered = await discoverExternalPlayer(
    source,
    env.PUBLIC_ORIGIN,
    env.CONTENT_ORIGIN,
  )
  return discovered.playerUrl ?? discovered.sourceUrl
}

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

export const externalDocumentRoutes = new Hono<{ Bindings: Env }>()
// The source owns the viewer query, so the footer changes language on /view.
externalDocumentRoutes.get('/view', (c) => {
  const to = c.req.query('to')
  if (!to?.startsWith(DOCUMENT_PREFIX)) return c.notFound()
  const target = URL.parse(to, c.req.url)
  if (!target?.pathname.startsWith(DOCUMENT_PREFIX)) return c.notFound()
  const path = target.pathname + target.search
  return externalDocumentKey(path.slice(DOCUMENT_PREFIX.length))
    ? c.redirect(path)
    : c.notFound()
})

externalDocumentRoutes.get('/view/*', (c, next) => {
  const url = new URL(c.req.url)
  const rest = url.pathname.slice(DOCUMENT_PREFIX.length) + url.search
  const bare = rest.replace(/^https?:\/\//iu, '')
  if (bare === rest) return next()
  return externalDocumentKey(bare)
    ? c.redirect(externalDocumentPath(rest), 301)
    : c.notFound()
})

externalDocumentRoutes.get('/view/*', async (c) => {
  const url = new URL(c.req.url)
  const rest = url.pathname.slice(DOCUMENT_PREFIX.length) + url.search
  const key = externalDocumentKey(rest)
  if (!key) return c.notFound()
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
      key,
      listings.map((listing) => listing.key),
      viewer,
      publicOrigin,
      source,
    ),
  ])
  for (const { href, label } of related.nativeMeetings) {
    if (!meetings.has(href)) meetings.set(href, label)
  }
  const lang = langOf(c)
  return c.html(
    await servicePage(
      c,
      first.title,
      externalDocumentBody(
        {
          title: first.title,
          presenter: first.presenter,
          source: document.registered.url,
          player,
          meetings: [...meetings].map(([href, label]) => ({ href, label })),
          posts: [...posts],
          related: externalDocumentRelatedSection(related, contentBase, lang),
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
})
