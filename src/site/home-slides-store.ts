import { and, desc, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { notBlockedBy } from '../blocks/store'
import { accounts, decks, deployments, profiles } from '../db/schema'
import { deckSlugSchema } from '../decks/deck-id'
import { notMutedBy } from '../mutes/store'
import { notHidden } from '../publication/takedown-store'
import { handleSchema } from '../share/handle'
import { readyListedVersion } from '../share/listed-source-store'
import type { DeckAfter } from './home-more'

const newSlide = z.object({
  deckId: z.string(),
  handle: handleSchema,
  slug: deckSlugSchema,
  title: z.string().nullable(),
  authorName: z.string().nullable(),
  readyAt: z.number().int(),
  deploymentId: z.string(),
  coverPath: z.string().nullable(),
})
export type NewSlide = Readonly<z.infer<typeof newSlide>>

/** Public slides, the most recently published first (F44-AC42, F44-AC50). */
export async function listNewSlides(
  database: D1Database,
  {
    limit,
    after,
    viewer,
    except = [],
  }: Readonly<{
    limit: number
    /** Only those sorted after this one. */
    after: DeckAfter | null
    /** Leaves out the slides of those they muted or blocked. */
    viewer: string | null
    /** The decks that stand on the page already (F44-AC43). */
    except?: readonly string[]
  }>,
): Promise<NewSlide[]> {
  const rows = await drizzle(database)
    .select({
      deckId: decks.id,
      handle: accounts.handle,
      slug: decks.slug,
      title: deployments.title,
      authorName: profiles.name,
      readyAt: deployments.ready_at,
      deploymentId: deployments.id,
      coverPath: deployments.cover_path,
    })
    .from(decks)
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(profiles, eq(profiles.user_id, accounts.user_id))
    .innerJoin(deployments, readyListedVersion)
    .where(
      and(
        notHidden,
        notMutedBy(viewer),
        notBlockedBy(viewer),
        except.length
          ? sql`${decks.id} NOT IN (SELECT value FROM json_each(${JSON.stringify(except)}))`
          : undefined,
        after
          ? sql`(${deployments.ready_at} < ${after.at}
              OR (${deployments.ready_at} = ${after.at} AND (
                ${accounts.handle} > ${after.handle}
                OR (${accounts.handle} = ${after.handle}
                  AND ${decks.slug} > ${after.slug}))))`
          : undefined,
      ),
    )
    // Those of the same second keep one order across pages.
    .orderBy(desc(deployments.ready_at), accounts.handle, decks.slug)
    .limit(limit)
  return newSlide.array().parse(rows)
}
