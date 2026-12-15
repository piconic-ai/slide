import { and, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import {
  accounts,
  decks,
  deploymentRowSchema,
  deployments,
  translationOptOuts,
} from '../db/schema'
import { notHidden } from '../publication/takedown-store'
import { readyListedVersion } from '../share/listed-source-store'

const eligibility = z.object({
  id: deploymentRowSchema.shape.id,
  stoppedTranslation: z.string().nullable(),
})

/** Only a true entry authorizes a card. Missing versions are no longer public. */
export async function readTitleEligibility(
  database: D1Database,
  deploymentIds: readonly string[],
): Promise<Map<string, boolean>> {
  if (!deploymentIds.length) return new Map()
  const ids = JSON.stringify([...new Set(deploymentIds)])
  const rows = await drizzle(database)
    .select({
      id: deployments.id,
      stoppedTranslation: translationOptOuts.user_id,
    })
    .from(deployments)
    .innerJoin(decks, readyListedVersion)
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(
      translationOptOuts,
      eq(translationOptOuts.user_id, decks.owner_user_id),
    )
    .where(
      and(
        sql`${deployments.id} IN (SELECT value FROM json_each(${ids}))`,
        notHidden,
      ),
    )
    .all()
  return new Map(
    eligibility
      .array()
      .parse(rows)
      .map(({ id, stoppedTranslation }) => [id, stoppedTranslation === null]),
  )
}
