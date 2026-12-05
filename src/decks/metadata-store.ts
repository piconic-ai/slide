/** The description of the same published or latest ready version the editor names. */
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
    )) AS description FROM decks WHERE id = ?`)
    .bind(pointed, id)
    .first<{ manual_title: string | null; description: string | null }>()
}

export async function saveDeckMetadata(
  database: D1Database,
  id: string,
  owner: string,
  field: 'title' | 'description',
  value: string,
) {
  const column = field === 'title' ? 'manual_title' : 'manual_description'
  const result = await database
    .prepare(
      `UPDATE decks SET ${column} = ? WHERE id = ? AND owner_user_id = ? AND deleted_at IS NULL`,
    )
    .bind(value, id, owner)
    .run()
  return result.meta.changes > 0
}
