import { playerForTalk } from './external-player'
import { publicEmbedUrl } from './external-oembed'

export const EXTERNAL_VIEWER_PATH = '/embed/external-talk/'

/** Known providers keep their existing player rules. Direct file downloads stay links. */
export function externalHtmlSource(
  raw: string,
  publicOrigin: string,
  contentOrigin: string,
) {
  const source = publicEmbedUrl(raw, publicOrigin, contentOrigin)
  if (!source) return null
  if (/^(?:www\.)?(?:speakerdeck\.com|docswell\.com)$/iu.test(source.hostname))
    return null
  if (
    /\.(?:pdf|pptx?|ppsx?|odp|docx?|xlsx?|zip|jpe?g|png|gif|webp|svg|mp[34]|webm)$/iu.test(
      source.pathname,
    )
  )
    return null
  return source.href
}

export const externalFramePolicy = (publicOrigin: string) =>
  `frame-src https://speakerdeck.com https://www.docswell.com ${new URL(EXTERNAL_VIEWER_PATH, publicOrigin).href}`

export function externalPlayerPath(
  talk: { id: number; url: string; playerUrl: string | null },
  publicOrigin: string,
  contentOrigin: string,
) {
  const native = playerForTalk(talk.url, talk.playerUrl)
  if (native) return native
  return externalHtmlSource(talk.url, publicOrigin, contentOrigin)
    ? EXTERNAL_VIEWER_PATH + talk.id
    : null
}
