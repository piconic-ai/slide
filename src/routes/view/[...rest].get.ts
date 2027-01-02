import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import type { Context, Next } from 'hono'
import { relatedFrameSources } from '../../share/x-post'
import { afterAnswer } from '../../app/after-answer'
import { currentOwner, readerLogin } from '../../auth/owner-middleware'
import { contentBaseOf } from '../../preview/config'
import { externalDocumentRelated } from '../../communities/external-document-related-store'
import { communityTitleTranslation } from '../../communities/handle-routes'
import { externalDocumentRelatedSection } from '../../communities/external-document-related-page'
import { homePagePolicy } from '../../decks/pages'
import { langOf } from '../../site/lang'
import type { LinkKind } from '../../links/link'
import { readLinkCard } from '../../links/link-card-store'
import { eventPagePath } from '../../links/link-address'
import {
  externalDocumentKey,
  externalDocumentPath,
} from '../../communities/external-document'
import { readExternalDocument } from '../../communities/external-document-store'
import { servicePage } from '../../site/service-page'
import { readKeptSlides } from '../../share/kept-list-store'
import { takesTranslatedCovers } from '../../site/translated-covers-shared-routes'
import { coloursOf } from '../../decks/slide-colours'
import { listedDeck } from '../../site/listed-slide'
import { externalDocumentBody } from '../../communities/external-document-page'
import { externalHttpUrl } from '../../communities/external-talk-input'
import { documentPlayer } from '../../communities/external-document-player-routes'
import { readClaimedDocument } from '../../external-slides/viewer-store'
import { externalSharePath } from '../../external-slides/share-path'
import { normalizedUrlOf } from '../../links/normalize'
import { viewerNotesOn } from '../../sticky-notes/store'
import { readShownWords } from '../../translations/words-shared-routes'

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

/** How many meetings of one document are read for their heading (F45-AC64). */
const MAX_MEETINGS_READ = 10

export default defineHandler(
  async (c: Context<{ Bindings: Env }>, next: Next) => {
    const url = new URL(c.req.url)
    const rest =
      url.pathname.slice(routeOf('GET /view').length + 1) + url.search
    const bare = rest.replace(/^https?:\/\//iu, '')
    if (bare === rest) return next()
    return externalDocumentKey(bare)
      ? c.redirect(externalDocumentPath(rest), 301)
      : c.notFound()
  },
  async (c) => {
    const url = new URL(c.req.url)
    const rest =
      url.pathname.slice(routeOf('GET /view').length + 1) + url.search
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
    const meetings = new Map<string, { kind: LinkKind; address: string }>()
    const posts = new Set<string>()
    for (const listing of listings) {
      meetings.set(eventPagePath(listing.key), {
        kind: 'event',
        address: listing.meetingUrl,
      })
      const post =
        listing.presenterPostUrl && externalHttpUrl(listing.presenterPostUrl)
      if (post) posts.add(post)
    }
    const contentBase = contentBaseOf(c.env)
    const [player, related, notes] = await Promise.all([
      selectPlayer(document, c.env, contentBase),
      externalDocumentRelated(
        c.env.DB,
        normalizedUrlOf(document.registered.url),
        listings.map((listing) => listing.key),
        viewer,
        publicOrigin,
        source,
      ),
      viewerNotesOn(c.env.DB, viewer, document.registered.url),
    ])
    for (const { href, ...meeting } of related.nativeMeetings) {
      if (!meetings.has(href)) meetings.set(href, meeting)
    }
    const meetingLinks = await Promise.all(
      [...meetings].map(async ([href, meeting], index) => {
        // Reading a page for its heading is the heavy part of this page, so only
        // the first few meetings are asked, and the others are shown by their
        // address, as is a page that cannot be read.
        const card =
          index < MAX_MEETINGS_READ &&
          href.startsWith(routeOf('GET /link') + '/')
            ? await readLinkCard(
                c.env.DB,
                href.slice((routeOf('GET /link') + '/').length),
              ).catch(() => null)
            : null
        return {
          ...meeting,
          href,
          ...(card && { heading: card.label, community: card.community }),
        }
      }),
    )
    const lang = langOf(c)
    const name = meetingLinks.flatMap(({ heading, community }) => [
      heading ?? '',
      community?.name ?? '',
    ])
    const [words, translation, kept] = await Promise.all([
      readShownWords(c.env, afterAnswer(c), { name }, lang),
      communityTitleTranslation(c.env, related.decks, lang),
      readKeptSlides(
        c.env,
        related.decks.map((deck) => listedDeck(deck)),
        lang,
      ),
    ])
    return c.html(
      await servicePage(
        c,
        first.title,
        externalDocumentBody(
          {
            sticky: {
              slide: url.pathname + url.search,
              reader: await readerLogin(c),
              notes,
            },
            title: first.title,
            author: { presenter: first.presenter },
            source: document.registered.url,
            player,
            meetings: meetingLinks,
            words,
            posts: [...posts],
            related: externalDocumentRelatedSection(
              related,
              lang,
              translation,
              kept,
            ),
          },
          lang,
        ),
        'wide',
        {
          pageClass: 'viewer',
          opened: 'slide',
          translatedCovers: takesTranslatedCovers(c.env),
          hasNotes: Boolean(notes?.length),
          colours: coloursOf(normalizedUrlOf(document.registered.url)),
          upload: 'none',
          languageSwitchUrl: new URL(
            routeOf('GET /view', { query: { to: url.pathname + url.search } }),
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
)
