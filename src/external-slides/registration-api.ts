import {
  discoverExternalPage,
  discoverFrameRefusal,
  type ExternalPage,
} from '../communities/external-oembed-client'
import { saveRegisteredPageText } from './cover-store'
import { parseUploadLimits } from '../uploads/limits'
import {
  decidePlacement,
  parseNewAuthorLimits,
  placementCapOf,
} from '../uploads/new-author-limits'
import {
  readNewSlideTimes,
  readRegisteredAt,
} from '../uploads/new-author-store'
import { parseRegistration } from './registration'
import { recordFrameRefusal, registerExternalSlide } from './registration-store'

/**
 * Both callers authenticate the author and check suspension before reaching
 * here. A caller that has just read the document's page passes what it
 * read, so the page is not read twice.
 */
export async function registerSource(
  env: Env,
  owner: string,
  url: string,
  read?: { page: ExternalPage | null },
) {
  const source = parseRegistration(url)
  if (!source.ok) return { kind: source.reason } as const
  const now = Math.floor(Date.now() / 1000)
  const registered = await readRegisteredAt(env.DB, owner)
  const cap = placementCapOf(
    now,
    registered,
    parseNewAuthorLimits(env.NEW_AUTHOR_LIMITS),
  )
  const result = await registerExternalSlide(env.DB, source.value, {
    owner,
    now,
    startsPerDay: parseUploadLimits(env.UPLOAD_LIMITS).startsPerDay,
    cap,
  })
  if (result.kind === 'new_author_limit') {
    // The same time an upload refused at this moment names (F42-AC32).
    const decision = decidePlacement(
      cap,
      cap === null ? [] : await readNewSlideTimes(env.DB, owner, cap),
    )
    return {
      kind: 'new_author_limit',
      availableAt: decision.kind === 'refused' ? decision.availableAt : null,
    } as const
  }
  if (result.kind !== 'created') return result
  // Both reads of the page run together, so registering waits for the slower one only.
  const [frameRefusal, page] = await Promise.all([
    discoverFrameRefusal(
      source.value.link.url,
      env.PUBLIC_ORIGIN,
      env.CONTENT_ORIGIN,
    ),
    read
      ? read.page
      : discoverExternalPage(
          source.value.link.url,
          env.PUBLIC_ORIGIN,
          env.CONTENT_ORIGIN,
        ),
  ])
  if (frameRefusal) await recordFrameRefusal(env.DB, result.id, frameRefusal)
  // Without a readable page the address stays the title (F47-AC41).
  if (page) await saveRegisteredPageText(env.DB, result.id, page)
  return { kind: 'created', slug: result.slug, frameRefusal } as const
}
