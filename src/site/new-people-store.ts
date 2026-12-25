import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { notBlocking } from '../blocks/store'
import {
  accounts,
  follows,
  mutes,
  profilePictures,
  profiles,
  suspensions,
} from '../db/schema'
import { personColumns, toPerson, type Person } from '../follows/store'

/**
 * Whom the top page never shows a reader (F44-AC17), followed or not: the
 * reader, the people they muted or blocked, and those who blocked them (a
 * follow would be refused).
 */
const shownToReader = (viewer: string) => {
  const person = accounts.user_id
  return and(
    sql`${person} <> ${viewer}`,
    sql`NOT EXISTS (SELECT 1 FROM ${mutes}
      WHERE ${mutes.muter_user_id} = ${viewer}
        AND ${mutes.muted_user_id} = ${person})`,
    notBlocking(viewer, person),
    notBlocking(person, viewer),
  )
}

/**
 * The people who registered most recently, for the top page (F44-AC17),
 * whether or not they published a slide. For a reader, only those they do
 * not follow, and never those `shownToReader` leaves out; suspended people
 * are left out for everyone.
 */
export async function listNewPeople(
  database: D1Database,
  query: Readonly<{ viewer: string | null; limit: number }>,
): Promise<Person[]> {
  const { viewer } = query
  const person = accounts.user_id
  const rows = await drizzle(database)
    .select(personColumns(viewer))
    .from(accounts)
    .leftJoin(suspensions, eq(suspensions.user_id, person))
    .leftJoin(profiles, eq(profiles.user_id, person))
    .leftJoin(profilePictures, eq(profilePictures.user_id, person))
    .where(
      and(
        isNull(suspensions.user_id),
        viewer === null
          ? undefined
          : and(
              shownToReader(viewer),
              sql`NOT EXISTS (SELECT 1 FROM ${follows}
                WHERE ${follows.follower_user_id} = ${viewer}
                  AND ${follows.followee_user_id} = ${person})`,
            ),
      ),
    )
    // People who registered in the same second keep one order.
    .orderBy(desc(accounts.created_at), desc(accounts.user_id))
    .limit(query.limit)
  return rows.map(toPerson)
}

/**
 * The people the reader follows, who registered most recently, to fill the
 * row (F44-AC17). Read from the reader's own follows, so the rows read
 * grow with how many they follow, not with everyone registered.
 */
export async function listFollowedPeople(
  database: D1Database,
  query: Readonly<{ viewer: string; limit: number }>,
): Promise<Person[]> {
  const { viewer } = query
  const person = accounts.user_id
  const rows = await drizzle(database)
    .select(personColumns(viewer))
    .from(follows)
    .innerJoin(accounts, eq(accounts.user_id, follows.followee_user_id))
    .leftJoin(suspensions, eq(suspensions.user_id, person))
    .leftJoin(profiles, eq(profiles.user_id, person))
    .leftJoin(profilePictures, eq(profilePictures.user_id, person))
    .where(
      and(
        eq(follows.follower_user_id, viewer),
        isNull(suspensions.user_id),
        shownToReader(viewer),
      ),
    )
    .orderBy(desc(accounts.created_at), desc(accounts.user_id))
    .limit(query.limit)
  return rows.map(toPerson)
}
