import { Hono } from 'hono'
import { langOf } from '../site/lang'
import { discoverExternalPlayer } from './external-oembed-client'
import { EXTERNAL_VIEWER_PATH, externalHtmlSource } from './external-viewer'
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
    // A row visible only on its community tab has no player on the gathering page.
    if (!talk || talk.backToCommunity !== null) return c.notFound()
    const { PUBLIC_ORIGIN, CONTENT_ORIGIN } = c.env
    const sourceUrl = externalHtmlSource(
      talk.url,
      PUBLIC_ORIGIN,
      CONTENT_ORIGIN,
    )
    if (!sourceUrl) return c.notFound()
    // Local Wrangler also has access to the host's network. Only use the
    // public Workers egress for requests to destinations chosen by a slide.
    const sources =
      process.env.NODE_ENV === 'production'
        ? await discoverExternalPlayer(sourceUrl, PUBLIC_ORIGIN, CONTENT_ORIGIN)
        : { sourceUrl, playerUrl: null }
    const view = { ...sources, originalUrl: talk.url, title: talk.title }
    c.set('framedBySelf', true)
    return c.html(externalViewerPage(view, langOf(c)), 200, {
      'Content-Security-Policy': externalViewerPolicy(view),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex',
    })
  },
)
