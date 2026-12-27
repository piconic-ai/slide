import type { MetadataChanges, MetadataField } from './metadata-form'

/**
 * The author's saved values, what the source says, and an external slide's source
 * address. The source is the external page, or the HTML of one version: the one
 * publication points at (`pointed`), or else the newest received. `title` is what
 * the slide is called with that version, while its author gave it no title.
 */
export function readDeckMetadata(
  database: D1Database,
  id: string,
  pointed: string | null,
) {
  return database
    .prepare(`
    SELECT d.manual_title, d.manual_description, x.source_url AS source,
    CASE WHEN v.id IS NULL THEN x.title ELSE v.title END AS title,
    CASE WHEN v.id IS NULL THEN x.original_title ELSE v.original_title END AS original_title,
    CASE WHEN v.id IS NULL THEN x.original_description ELSE v.original_description END AS original_description
    FROM decks d
    LEFT JOIN external_slides x ON x.deck_id = d.id
    LEFT JOIN deployments v ON v.id = (
      SELECT id FROM deployments
      WHERE deck_id = d.id AND state = 'ready'
      ORDER BY (id = ?) DESC, coalesce(ready_at, created_at) DESC, rowid DESC LIMIT 1
    )
    WHERE d.id = ?`)
    .bind(pointed, id)
    .first<{
      manual_title: string | null
      manual_description: string | null
      source: string | null
      title: string | null
      original_title: string | null
      original_description: string | null
    }>()
}

/** Saves the changed fields in one write; false when the deck is not the owner's. */
export async function saveDeckMetadata(
  database: D1Database,
  id: string,
  owner: string,
  changes: MetadataChanges,
) {
  const columns = [
    ...(changes.title === undefined
      ? []
      : [['manual_title', changes.title] as const]),
    ...(changes.description === undefined
      ? []
      : [['manual_description', changes.description] as const]),
  ]
  if (columns.length === 0) return true
  const result = await database
    .prepare(
      `UPDATE decks SET ${columns.map(([column]) => `${column} = ?`).join(', ')} WHERE id = ? AND owner_user_id = ? AND deleted_at IS NULL`,
    )
    .bind(...columns.map(([, value]) => value), id, owner)
    .run()
  return result.meta.changes > 0
}

/**
 * Drops the author's value of one field, so it follows the source again;
 * false when the deck is not the owner's.
 */
export async function revertDeckMetadata(
  database: D1Database,
  id: string,
  owner: string,
  field: MetadataField,
) {
  const column = field === 'title' ? 'manual_title' : 'manual_description'
  const result = await database
    .prepare(
      `UPDATE decks SET ${column} = NULL WHERE id = ? AND owner_user_id = ? AND deleted_at IS NULL`,
    )
    .bind(id, owner)
    .run()
  return result.meta.changes > 0
}
