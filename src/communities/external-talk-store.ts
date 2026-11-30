import { and, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { externalTalks } from '../db/schema'
import { normalizedUrlOf } from '../links/normalize'

type AddResult =
  | { kind: 'added'; id: number }
  | { kind: 'duplicate' }
  | { kind: 'full' }

export async function addExternalTalk(
  database: D1Database,
  input: Readonly<{
    communityId: number
    meetingUrl: string
    gatherKey: string
    url: string
    title: string
    presenter: string
    playerUrl: string | null
    addedBy: string
    now: number
  }>,
): Promise<AddResult> {
  const db = drizzle(database)
  const normalized = normalizedUrlOf(input.url)
  const gathering = eq(externalTalks.gather_key, input.gatherKey)
  const insert = db
    .insert(externalTalks)
    .select(
      db
        .select({
          id: sql<null>`NULL`.as('id'),
          community_id: sql<number>`${input.communityId}`.as('community_id'),
          gather_key: sql<string>`${input.gatherKey}`.as('gather_key'),
          meeting_url: sql<string>`${input.meetingUrl}`.as('meeting_url'),
          url: sql<string>`${input.url}`.as('url'),
          normalized_url: sql<string>`${normalized}`.as('normalized_url'),
          title: sql<string>`${input.title}`.as('title'),
          presenter: sql<string>`${input.presenter}`.as('presenter'),
          player_url: sql<string | null>`${input.playerUrl}`.as('player_url'),
          added_by: sql<string>`${input.addedBy}`.as('added_by'),
          created_at: sql<number>`${input.now}`.as('created_at'),
        })
        .from(sql`(SELECT 1)`)
        .where(
          sql`(SELECT count(*) FROM ${externalTalks} WHERE ${gathering}) < 100`,
        ),
    )
    .onConflictDoNothing({
      target: [externalTalks.gather_key, externalTalks.normalized_url],
    })
  const [existing, added] = await db.batch([
    db
      .select({ id: externalTalks.id })
      .from(externalTalks)
      .where(and(gathering, eq(externalTalks.normalized_url, normalized)))
      .limit(1),
    insert.returning({ id: externalTalks.id }),
  ])
  if (added[0]) return { kind: 'added', id: added[0].id }
  return existing.length > 0 ? { kind: 'duplicate' } : { kind: 'full' }
}
