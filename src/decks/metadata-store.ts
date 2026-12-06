import type { MetadataChanges } from './metadata-form'

/**
 * The saved title, the description of the same published or latest ready
 * version the editor names, and an external slide's source address.
 */
export function readDeckMetadata(
  database: D1Database,
  id: string,
  pointed: string | null,
) {
  return database
    .prepare(`
    SELECT manual_title, coalesce(manual_description, (
      SELECT description FROM deployments
      WHERE deck_id = decks.id AND state = 'ready'
      ORDER BY (id = ?) DESC, coalesce(ready_at, created_at) DESC, rowid DESC LIMIT 1
    )) AS description,
    (SELECT source_url FROM external_slides WHERE deck_id = decks.id) AS source
    FROM decks WHERE id = ?`)
    .bind(pointed, id)
    .first<{
      manual_title: string | null
      description: string | null
      source: string | null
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
