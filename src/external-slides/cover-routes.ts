import { html } from 'hono/html'
import { publicEmbedUrl } from '../communities/external-oembed'
import { discoverExternalCover } from '../communities/external-oembed-client'
import { saveSlideCover } from './cover-store'

export async function externalCoverHead(
  env: Env,
  doc: {
    id: string
    source: string
    coverImage: string | null
    coverExpires: number | null
  },
) {
  const { PUBLIC_ORIGIN, CONTENT_ORIGIN } = env
  const source = publicEmbedUrl(doc.source, PUBLIC_ORIGIN, CONTENT_ORIGIN, true)
  if (!source) return html``
  const now = Date.now()
  let image = doc.coverImage
  if (doc.coverExpires === null || doc.coverExpires <= now) {
    image = await discoverExternalCover(
      source.href,
      PUBLIC_ORIGIN,
      CONTENT_ORIGIN,
    )
    if (!(await saveSlideCover(env.DB, doc.id, doc.source, image, now)))
      return html``
  }
  const url = image && publicEmbedUrl(image, PUBLIC_ORIGIN, CONTENT_ORIGIN)
  return url
    ? html`<meta property="og:image" content="${url.href}" />
        <meta name="twitter:card" content="summary_large_image" />`
    : html``
}
