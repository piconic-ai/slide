import { discoverFrameRefusal } from '../communities/external-oembed-client'
import { parseUploadLimits } from '../uploads/limits'
import {
  parseNewAuthorLimits,
  placementCapOf,
} from '../uploads/new-author-limits'
import { readRegisteredAt } from '../uploads/new-author-store'
import { parseRegistration } from './registration'
import { registerExternalSlide } from './registration-store'

/** Both callers authenticate the author and check suspension before reaching here. */
export async function registerSource(env: Env, owner: string, url: string) {
  const source = parseRegistration(url)
  if (!source.ok) return { kind: source.reason } as const
  const now = Math.floor(Date.now() / 1000)
  const registered = await readRegisteredAt(env.DB, owner)
  return registerExternalSlide(env.DB, source.value, {
    owner,
    now,
    startsPerDay: parseUploadLimits(env.UPLOAD_LIMITS).startsPerDay,
    cap: placementCapOf(
      now,
      registered,
      parseNewAuthorLimits(env.NEW_AUTHOR_LIMITS),
    ),
    frameRefusal:
      process.env.NODE_ENV === 'production'
        ? await discoverFrameRefusal(
            source.value.link.url,
            env.PUBLIC_ORIGIN,
            env.CONTENT_ORIGIN,
          )
        : null,
  })
}
