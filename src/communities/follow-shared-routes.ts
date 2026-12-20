import { routeOf } from '@/zero/shared'
import { recordFrom } from '../metrics/record-routes'
import type { Context } from 'hono'
import { currentOwner } from '../auth/owner-middleware'
import { handleSchema } from '../share/handle'
import { returnToShare } from '../share/path'
import { afterChange, signedOut } from '../site/form-response-routes'
import {
  findCommunityIdByHandle,
  isFollowingCommunity,
  type CommunityFollowPair,
} from './follow-store'

/** Answers whether the change was a new follow, which is the one counted. */
export type Change = (
  database: D1Database,
  pair: CommunityFollowPair,
) => Promise<unknown>

/**
 * Reads the form, then makes the change for the signed-in reader and the
 * community that holds the handle; a handle no community holds changes
 * nothing. The reader returns to `back`, or, asking for JSON, learns
 * whether they follow it now. A reader who is not signed in is sent to sign
 * in and back, and nothing is changed: the follow is not carried over.
 */
export async function changeFollow(
  c: Context<{ Bindings: Env }>,
  change: Change,
) {
  const form = await c.req.parseBody()
  const back = returnToShare(form.back)
  const owner = await currentOwner(c)
  if (!owner)
    return signedOut(c, () =>
      c.redirect(routeOf('GET /login', { query: { to: back } }), 303),
    )
  const handle = handleSchema.safeParse(form.handle)
  const communityId = handle.success
    ? await findCommunityIdByHandle(c.env.DB, handle.data)
    : null
  const pair =
    communityId === null ? null : { userId: owner.userId, communityId }
  if (pair && (await change(c.env.DB, pair)) === true)
    recordFrom(c, {
      name: 'community_followed',
      communityId: String(pair.communityId),
    })
  return afterChange(c, back, async () => ({
    following: pair !== null && (await isFollowingCommunity(c.env.DB, pair)),
  }))
}
