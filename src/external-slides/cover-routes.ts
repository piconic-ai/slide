import { html } from 'hono/html'
import { publicEmbedUrl } from '../communities/external-oembed'
import { discoverExternalCover } from '../communities/external-oembed-client'
import { readClaimedDocument } from './viewer-store'
import { saveSlideCover } from './cover-store'

export async function externalCoverHead(
  env: Env,
  doc: {
    id: string
    key: string
    handle: string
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
    await saveSlideCover(
      env.DB,
      doc.id,
      doc.source,
      image,
      now,
      doc.coverExpires,
    )
    // A concurrent refresh or withdrawal may have won while the network was pending.
    const saved = await readClaimedDocument(
      env.DB,
      doc.key,
      doc.key,
      doc.handle,
    )
    if (saved.kind !== 'public' || saved.document.id !== doc.id) return html``
    image = saved.document.coverImage
  }
  const url = image && publicEmbedUrl(image, PUBLIC_ORIGIN, CONTENT_ORIGIN)
  return url
    ? html`<meta property="og:image" content="${url.href}" />
        <meta name="twitter:card" content="summary_large_image" />`
    : html``
}
