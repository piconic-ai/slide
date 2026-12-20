import { checkHandle } from '../auth/handle-rules'
import { resolveHandle } from '../handles/store'
import type { Handle } from '../share/handle'

/** What an operator's action on a community left to say, as `?result=`. */
export const COMMUNITY_RESULTS = [
  'community_admin_added',
  'community_admin_already',
  'community_admin_removed',
  'community_admin_last',
  'community_person_unknown',
  'community_renamed',
  'community_handle_taken',
  'community_handle_held',
  'community_handle_invalid',
  'community_deleted',
  'community_not_found',
  'community_confirm_mismatch',
] as const
export type CommunityResult = (typeof COMMUNITY_RESULTS)[number]

export const handleOf = (value: unknown): Handle | null => {
  if (typeof value !== 'string') return null
  const checked = checkHandle(value.trim().replace(/^@/u, '').toLowerCase())
  return checked.kind === 'valid' ? checked.handle : null
}

/** The community a typed handle names, or null. */
export async function communityOf(database: D1Database, value: unknown) {
  const handle = handleOf(value)
  if (handle === null) return null
  const held = await resolveHandle(database, handle)
  return held.kind === 'community'
    ? { id: Number(held.communityId), handle }
    : null
}
