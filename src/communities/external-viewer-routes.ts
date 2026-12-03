import { Hono } from 'hono'
import { langOf } from '../site/lang'
import {
  discoverExternalPlayer,
  resolveSpeakerDeckPlayer,
} from './external-oembed-client'
import {
  EXTERNAL_VIEWER_PATH,
  externalHtmlSource,
  speakerDeckDocument,
} from './external-viewer'
import {
  externalViewerPage,
  externalViewerPolicy,
} from './external-viewer-page'
import { readPublicExternalTalk } from './public-external-talk-store'

export const externalViewerRoutes = new Hono<{
  Bindings: Env
  Variables: { framedBySelf?: boolean }
}>()
externalViewerRoutes.get(
  EXTERNAL_VIEWER_PATH + ':id{[1-9][0-9]*}',
  async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isSafeInteger(id)) return c.notFound()
    const talk = await readPublicExternalTalk(c.env.DB, id)
    if (!talk) return c.notFound()
    const { PUBLIC_ORIGIN, CONTENT_ORIGIN } = c.env
    const documentUrl = speakerDeckDocument(talk.url)
    if (documentUrl) {
      const player = await resolveSpeakerDeckPlayer(documentUrl)
      if (player) {
        c.header('Cache-Control', 'no-store')
        c.header('Referrer-Policy', 'no-referrer')
        return c.redirect(player)
      }
    }
    const sourceUrl = externalHtmlSource(
      talk.url,
      PUBLIC_ORIGIN,
      CONTENT_ORIGIN,
    )
    if (!documentUrl && !sourceUrl) return c.notFound()
    // Locally only the fixed Speaker Deck endpoint can be contacted.
    const sources =
      sourceUrl && process.env.NODE_ENV === 'production'
        ? await discoverExternalPlayer(sourceUrl, PUBLIC_ORIGIN, CONTENT_ORIGIN)
        : { sourceUrl, playerUrl: null }
    const view = { ...sources, originalUrl: talk.url, title: talk.title }
    c.set('framedBySelf', true)
    return c.html(externalViewerPage(c, view, langOf(c)), 200, {
      'Content-Security-Policy': externalViewerPolicy(view),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex',
    })
  },
)
