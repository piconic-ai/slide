import { createFactory } from 'hono/factory'
import { z } from 'zod'
import { serviceOrigins } from '../site/service-origins'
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

type ExternalViewerEnv = {
  Bindings: Env
  Variables: { framedBySelf?: boolean }
}
// The handler sets framedBySelf for the framing policy.
const { defineHandler } = createFactory<ExternalViewerEnv>()

export const externalViewerRoutes = new Hono<ExternalViewerEnv>()
externalViewerRoutes.get(
  EXTERNAL_VIEWER_PATH + ':id{[1-9][0-9]*}',
  defineHandler({ param: z.object({ id: z.string() }) })(
    async (c, { param }) => {
      const id = Number(param.id)
      if (!Number.isSafeInteger(id)) return c.notFound()
      const talk = await readPublicExternalTalk(c.env.DB, id)
      if (!talk) return c.notFound()
      const own = serviceOrigins(c.env)
      const documentUrl = speakerDeckDocument(talk.url)
      if (documentUrl) {
        const player = await resolveSpeakerDeckPlayer(documentUrl)
        if (player) {
          c.header('Cache-Control', 'no-store')
          c.header('Referrer-Policy', 'no-referrer')
          return c.redirect(player)
        }
      }
      const sourceUrl = externalHtmlSource(talk.url, own)
      if (!documentUrl && !sourceUrl) return c.notFound()
      // Locally only the fixed Speaker Deck endpoint can be contacted.
      const sources =
        sourceUrl && process.env.NODE_ENV === 'production'
          ? await discoverExternalPlayer(sourceUrl, own)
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
  ),
)
