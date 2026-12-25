import { serviceOrigins } from '../site/service-origins'
import { saveExternalCover } from './external-cover-store'
import { publicEmbedUrl } from './external-oembed'
import { discoverExternalCover } from './external-oembed-client'
import { readPublicExternalTalk } from './public-external-talk-store'

/**
 * The image that is the cover of a listed slide on another site. What is known
 * of it is kept for a while and then looked up again. Null when the slide is
 * not public, names no image, or was changed or hidden meanwhile.
 */
export async function externalTalkCover(
  env: Env,
  talkId: string,
): Promise<URL | null> {
  const id = Number(talkId)
  if (!Number.isSafeInteger(id)) return null
  const talk = await readPublicExternalTalk(env.DB, id)
  if (!talk) return null
  const own = serviceOrigins(env)
  // The page may be at an HTTP address; its image may not.
  const source = publicEmbedUrl(talk.url, own, true)
  if (!source) return null

  const now = Date.now()
  const fresh =
    talk.coverSource === talk.url &&
    talk.coverExpires !== null &&
    talk.coverExpires > now
  const image = fresh
    ? talk.coverImage
    : await discoverExternalCover(source.href, own)
  if (!fresh && !(await saveExternalCover(env.DB, id, talk.url, image, now)))
    return null
  return image ? publicEmbedUrl(image, own) : null
}
