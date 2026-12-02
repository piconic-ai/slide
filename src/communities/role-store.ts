import { sql, type AnyColumn } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { CommunityRole } from './community'
import { communityAdmins, communityModerators } from '../db/schema'

const hasRole = (
  table: typeof communityAdmins | typeof communityModerators,
  communityId: number | AnyColumn,
  userId: string,
) =>
  sql`${communityId} IN (SELECT ${table.community_id} FROM ${table} WHERE ${table.user_id} = ${userId})`

export const mayManageExternalTalks = (
  communityId: number | AnyColumn,
  userId: string | null,
) =>
  userId === null
    ? sql`0`
    : sql`(${hasRole(communityAdmins, communityId, userId)} OR ${hasRole(communityModerators, communityId, userId)})`

/** Return the most privileged role a reader holds in this community. */
export async function communityRole(
  database: D1Database,
  communityId: number,
  userId: string | null,
) {
  if (userId === null) return null
  const row = await drizzle(database).get<{
    role: CommunityRole | null
  }>(sql`
    SELECT CASE WHEN ${hasRole(communityAdmins, communityId, userId)} THEN 'admin'
                WHEN ${hasRole(communityModerators, communityId, userId)} THEN 'moderator'
           END AS role`)
  return row.role
}
