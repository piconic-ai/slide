import { and, desc, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { communities, communityFollows, handles } from '../db/schema'
import { handleSchema } from '../share/handle'
import type { ListedCommunity } from './community'

/** A community that stands holds a handle; one being deleted may not. */
const holdsHandle = and(
  eq(handles.owner_kind, 'community'),
  eq(handles.owner_id, sql`CAST(${communities.id} AS TEXT)`),
)

const listedRow = z.object({
  id: z.number().int().positive(),
  handle: handleSchema,
  name: z.string(),
  logoAt: z.number().int().nullable(),
})

/**
 * One page of every community, the newest made first (F30-AC47). Whether
 * it has talks, and who made it, change nothing: a community is not a
 * person, so one made by someone the reader blocked is listed too.
 */
export async function listNewCommunities(
  database: D1Database,
  query: Readonly<{
    limit: number
    offset: number
    /** Leave out the communities this person follows (F44-AC18). */
    notFollowedBy?: string | null
  }>,
): Promise<readonly ListedCommunity[]> {
  const rows = await drizzle(database)
    .select({
      id: communities.id,
      handle: handles.handle,
      name: communities.name,
      logoAt: communities.logo_at,
    })
    .from(communities)
    .innerJoin(handles, holdsHandle)
    .where(
      query.notFollowedBy
        ? sql`NOT EXISTS (SELECT 1 FROM ${communityFollows}
            WHERE ${communityFollows.user_id} = ${query.notFollowedBy}
              AND ${communityFollows.community_id} = ${communities.id})`
        : undefined,
    )
    // Communities made in the same second keep one order across pages.
    .orderBy(desc(communities.created_at), desc(communities.id))
    .limit(query.limit)
    .offset(query.offset)
  return listedRow.array().parse(rows)
}

/** The communities that a person follows, and since when (F54-AC7). */
export async function listFollowedCommunities(
  database: D1Database,
  userId: string,
): Promise<readonly (ListedCommunity & Readonly<{ since: number }>)[]> {
  const rows = await drizzle(database)
    .select({
      id: communities.id,
      handle: handles.handle,
      name: communities.name,
      logoAt: communities.logo_at,
      since: communityFollows.created_at,
    })
    .from(communityFollows)
    .innerJoin(communities, eq(communities.id, communityFollows.community_id))
    .innerJoin(handles, holdsHandle)
    .where(eq(communityFollows.user_id, userId))
    .orderBy(communityFollows.created_at, communities.id)
  return listedRow.extend({ since: z.number().int() }).array().parse(rows)
}

/** How many communities the whole list has, over all its pages. */
export async function countCommunities(database: D1Database): Promise<number> {
  const [row] = await drizzle(database)
    .select({ count: sql<number>`count(*)` })
    .from(communities)
    .innerJoin(handles, holdsHandle)
  return row?.count ?? 0
}
