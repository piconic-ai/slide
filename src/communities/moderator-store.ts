import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  accounts,
  communityAdmins,
  communityModerators,
  profilePictures,
  profiles,
  suspensions,
} from '../db/schema'
import { authorFaceFields } from '../profile/author-face-store'
import { authorAvatarUrl } from '../profile/face'
import { handleSchema, type Handle } from '../share/handle'
import type { Person } from '../follows/store'

export type Moderator = Pick<Person, 'userId' | 'handle' | 'name'>

/** The handle index bounds both exact and prefix lookups. */
export async function searchModeratorAccounts(
  database: D1Database,
  query: Handle,
) {
  const rows = await drizzle(database)
    .select({
      handle: accounts.handle,
      name: profiles.name,
      ...authorFaceFields,
    })
    .from(accounts)
    .leftJoin(profiles, eq(profiles.user_id, accounts.user_id))
    .leftJoin(profilePictures, eq(profilePictures.user_id, accounts.user_id))
    .leftJoin(suspensions, eq(suspensions.user_id, accounts.user_id))
    .where(
      and(
        query.length < 3
          ? eq(accounts.handle, query)
          : sql`${accounts.handle} GLOB ${query + '*'}`,
        // Match public profile IDs before applying the result limit.
        sql`length(CAST(${accounts.user_id} AS BLOB)) = length(${accounts.user_id})
          AND length(${accounts.user_id}) BETWEEN 1 AND 64
          AND ${accounts.user_id} NOT GLOB '*[^A-Za-z0-9_-]*'`,
        isNull(suspensions.user_id),
      ),
    )
    .orderBy(asc(accounts.handle))
    .limit(10)
  return rows.map((row) => ({
    userId: row.authorUserId,
    handle: handleSchema.parse(row.handle),
    name: row.name,
    avatarUrl: authorAvatarUrl(row),
  }))
}

export async function listCommunityModerators(
  database: D1Database,
  communityId: number,
): Promise<readonly Moderator[]> {
  const rows = await drizzle(database)
    .select({
      userId: accounts.user_id,
      handle: accounts.handle,
      name: profiles.name,
    })
    .from(communityModerators)
    .innerJoin(accounts, eq(accounts.user_id, communityModerators.user_id))
    .leftJoin(profiles, eq(profiles.user_id, accounts.user_id))
    .where(eq(communityModerators.community_id, communityId))
    .orderBy(asc(accounts.handle))
  return rows.map((row) => ({ ...row, handle: handleSchema.parse(row.handle) }))
}

type Appointment = Readonly<{
  communityId: number
  adminId: string
  userId: string
}>

const actingAdmin = ({ communityId, adminId }: Appointment) =>
  sql`EXISTS (SELECT 1 FROM ${communityAdmins} WHERE ${communityAdmins.community_id} = ${communityId}
    AND ${communityAdmins.user_id} = ${adminId})`

/** The account still owns the handle from the selected card at the moment of the grant. */
export async function appointModerator(
  database: D1Database,
  input: Appointment & Readonly<{ handle: Handle; now: number }>,
) {
  const db = drizzle(database)
  const candidate = db
    .select({
      community_id: sql<number>`${input.communityId}`.as('community_id'),
      user_id: accounts.user_id,
      added_at: sql<number>`${input.now}`.as('added_at'),
    })
    .from(accounts)
    .leftJoin(suspensions, eq(suspensions.user_id, accounts.user_id))
    .where(
      and(
        eq(accounts.user_id, input.userId),
        eq(accounts.handle, input.handle),
        isNull(suspensions.user_id),
        actingAdmin(input),
      ),
    )
  const [added, eligible] = await db.batch([
    db.insert(communityModerators).select(candidate).onConflictDoNothing(),
    candidate.limit(1),
  ])
  if (added.meta.changes) return 'moderator-added'
  return eligible.length ? 'moderator-already' : 'moderator-unknown'
}

export async function removeModerator(
  database: D1Database,
  input: Appointment,
) {
  const deleted = await drizzle(database)
    .delete(communityModerators)
    .where(
      and(
        eq(communityModerators.community_id, input.communityId),
        eq(communityModerators.user_id, input.userId),
        actingAdmin(input),
      ),
    )
    .returning({ userId: communityModerators.user_id })
  return deleted.length ? 'moderator-removed' : 'moderator-absent'
}
