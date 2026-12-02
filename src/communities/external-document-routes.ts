import { Hono } from 'hono'
import { PAGE_POLICY } from '../decks/pages'
import { langOf } from '../site/lang'
import { eventPagePath } from '../links/link-address'
import { externalDocumentKey, DOCUMENT_PREFIX } from './external-document'
import { externalDocumentListings } from './external-document-store'
import { externalDocumentPage } from './external-document-page'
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

export const externalDocumentRoutes = new Hono<{ Bindings: Env }>()
externalDocumentRoutes.get('/view/*', async (c) => {
  const url = new URL(c.req.url)
  const key = externalDocumentKey(
    url.pathname.slice(DOCUMENT_PREFIX.length) + url.search,
  )
  if (!key) return c.notFound()
  const listings = await externalDocumentListings(c.env.DB, key)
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
  const player = await documentPlayer(first, c.env)
  return c.html(
    externalDocumentPage(
      {
        title: first.title,
        presenter: first.presenter,
        source: first.url,
        player,
        meetings: [...meetings].map(([href, label]) => ({ href, label })),
        posts: [...posts],
      },
      langOf(c),
      url,
    ),
    200,
    {
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        PAGE_POLICY +
        '; frame-src ' +
        (player ? new URL(player).origin : "'none'"),
      'Referrer-Policy': 'no-referrer',
    },
  )
})
