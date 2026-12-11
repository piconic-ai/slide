import { serviceOrigins } from '../site/service-origins'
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
import {
  recordFrameRefusal,
  registerExternalSlide,
  takeOverExternalSlide,
} from './registration-store'

/** The limits the owner registers under at this moment. */
async function placementOf(env: Env, owner: string) {
  const now = Math.floor(Date.now() / 1000)
  const registered = await readRegisteredAt(env.DB, owner)
  const cap = placementCapOf(
    now,
    registered,
    parseNewAuthorLimits(env.NEW_AUTHOR_LIMITS),
  )
  return {
    owner,
    now,
    startsPerDay: parseUploadLimits(env.UPLOAD_LIMITS).startsPerDay,
    cap,
  }
}

/** The refusal at the new-author limit, with when it lifts (F42-AC32). */
async function newAuthorRefusal(
  env: Env,
  placement: Awaited<ReturnType<typeof placementOf>>,
) {
  const { cap, owner } = placement
  const decision = decidePlacement(
    cap,
    cap === null ? [] : await readNewSlideTimes(env.DB, owner, cap),
  )
  return {
    kind: 'new_author_limit',
    availableAt: decision.kind === 'refused' ? decision.availableAt : null,
  } as const
}

/** Reads the new draft's page, unless the caller has, and keeps what it says. */
async function completeDraft(
  env: Env,
  url: string,
  created: { id: string; slug: string },
  read?: { page: ExternalPage | null },
) {
  // Both reads of the page run together, so registering waits for the slower one only.
  const own = serviceOrigins(env)
  const [frameRefusal, page] = await Promise.all([
    discoverFrameRefusal(url, env.PUBLIC_ORIGIN, own),
    read ? read.page : discoverExternalPage(url, own),
  ])
  if (frameRefusal) await recordFrameRefusal(env.DB, created.id, frameRefusal)
  // Without a readable page the address stays the title (F47-AC41).
  if (page) await saveRegisteredPageText(env.DB, created.id, page)
  return { kind: 'created', slug: created.slug, frameRefusal } as const
}

/** Both callers authenticate the author and check suspension before reaching here. */
export async function registerSource(env: Env, owner: string, url: string) {
  const source = parseRegistration(url)
  if (!source.ok) return { kind: source.reason } as const
  const placement = await placementOf(env, owner)
  const result = await registerExternalSlide(env.DB, source.value, placement)
  if (result.kind === 'new_author_limit')
    return newAuthorRefusal(env, placement)
  if (result.kind !== 'created') return result
  return completeDraft(env, source.value.link.url, result)
}

/**
 * Replaces the disputed registration of `url` with the claimant's draft in
 * one transaction, once the claimant proved the document theirs. On any
 * refusal nothing is deleted and the dispute stays open. The page just read
 * gives the draft its title and description (F47-AC39).
 */
export async function takeOverSource(
  env: Env,
  claimant: string,
  url: string,
  proof: { disputeId: string; page: ExternalPage },
) {
  const source = parseRegistration(url)
  if (!source.ok) return { kind: source.reason } as const
  const placement = await placementOf(env, claimant)
  const result = await takeOverExternalSlide(env.DB, source.value, {
    ...placement,
    disputeId: proof.disputeId,
  })
  if (result.kind === 'new_author_limit')
    return newAuthorRefusal(env, placement)
  if (result.kind !== 'created') return result
  return completeDraft(env, source.value.link.url, result, {
    page: proof.page,
  })
}
