import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { ownDeckRowSchema, toOwnDeck, type OwnDeck } from './own-decks'

/**
 * The author's own live slides, the most recently changed first. Each
 * comes with the version its card shows: the public one, or else the newest
 * that finished receiving.
 * `slug` narrows the list to one slide.
 */
export async function listOwnDecks(
  database: D1Database,
  ownerUserId: string,
  slug?: string,
): Promise<OwnDeck[]> {
  const rows = await drizzle(database).all(sql`
    SELECT
      d.id,
      d.slug,
      d.colours,
      d.created_at,
      d.public_deployment_id,
      d.paused_at,
      d.hidden_at,
      d.first_published_at,
      e.title AS external_title,
      e.frame_refusal AS frame_refusal,
      e.normalized_url AS external_url,
      e.published_at AS external_published_at,
      shown.id AS shown_id,
      shown.title AS shown_title,
      shown.cover_path AS shown_cover_path,
      newest.ready_at AS newest_ready_at
    FROM decks d
    LEFT JOIN external_slides e ON e.deck_id = d.id
    LEFT JOIN deployments newest ON newest.id = (
      SELECT id FROM deployments
      WHERE deck_id = d.id AND state = 'ready'
      ORDER BY ready_at DESC, rowid DESC
      LIMIT 1
    )
    LEFT JOIN deployments shown
      ON shown.id = coalesce(d.public_deployment_id, newest.id)
    WHERE d.owner_user_id = ${ownerUserId}
      AND d.deleted_at IS NULL
      AND d.slug IS NOT NULL
      AND (${slug ?? null} IS NULL OR d.slug = ${slug ?? null})
    ORDER BY coalesce(newest.ready_at, e.published_at, d.created_at) DESC, d.slug
  `)
  return rows.map((row) => toOwnDeck(ownDeckRowSchema.parse(row)))
}
