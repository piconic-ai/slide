import { and, desc, eq, isNotNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { notBlockedBy } from '../blocks/store'
import {
  accounts,
  decks,
  deployments,
  profilePictures,
  profiles,
} from '../db/schema'
import { chosenColoursSchema } from '../decks/chosen-colours'
import { deckSlugSchema } from '../decks/deck-id'
import { notMutedBy } from '../mutes/store'
import { authorFaceFields } from '../profile/author-face-store'
import { authorAvatarUrl, authorFaceColumns } from '../profile/face'
import { notHidden } from '../publication/takedown-store'
import { firstEventId } from '../events/first-event-store'
import { firstEventName } from '../events/store'
import { handleSchema } from '../share/handle'
import { readyListedVersion } from '../share/listed-source-store'
import type { DeckAfter } from './home-more'

const newSlide = z.object({
  deckId: z.string(),
  handle: handleSchema,
  slug: deckSlugSchema,
  title: z.string().nullable(),
  authorName: z.string().nullable(),
  avatarUrl: authorFaceColumns.transform(authorAvatarUrl),
  /** The event it was first presented at, if any, and its name, if it has one. */
  firstEventId: z.number().int().nullable(),
  event: z.string().nullable(),
  /** When it first became public. */
  publishedAt: z.number().int(),
  deploymentId: z.string(),
  coverPath: z.string().nullable(),
  colours: chosenColoursSchema,
})
export type NewSlide = Readonly<z.infer<typeof newSlide>>

/**
 * Public slides, those that first became public last before the others (F44-AC42,
 * F44-AC44, F44-AC50). A new version of a slide does not bring it back.
 */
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
      avatarUrl: authorFaceFields,
      firstEventId,
      event: firstEventName,
      publishedAt: decks.first_published_at,
      deploymentId: deployments.id,
      coverPath: deployments.cover_path,
      colours: decks.colours,
    })
    .from(decks)
    // Not to be turned around: the slides are walked by the index of their
    // order, until there are enough (COST-AC6).
    .crossJoin(deployments)
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(profiles, eq(profiles.user_id, accounts.user_id))
    .leftJoin(profilePictures, eq(profilePictures.user_id, accounts.user_id))
    .where(
      and(
        readyListedVersion,
        notHidden,
        notMutedBy(viewer),
        notBlockedBy(viewer),
        except.length
          ? sql`${decks.id} NOT IN (SELECT value FROM json_each(${JSON.stringify(except)}))`
          : undefined,
        // Every slide that is public has one (migration 0095).
        isNotNull(decks.first_published_at),
        after
          ? sql`(${decks.first_published_at} < ${after.at}
              OR (${decks.first_published_at} = ${after.at} AND (
                ${accounts.handle} > ${after.handle}
                OR (${accounts.handle} = ${after.handle}
                  AND ${decks.slug} > ${after.slug}))))`
          : undefined,
      ),
    )
    // Those of the same second keep one order across pages.
    .orderBy(desc(decks.first_published_at), accounts.handle, decks.slug)
    .limit(limit)
  return newSlide.array().parse(rows)
}
