import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decks, deployments, uploadFiles } from '../db/schema'
import { notHidden } from '../publication/takedown-store'

/**
 * What the image of a page needs to know of a deployment: the cover that
 * stands in for a page that could not be taken. Null for an unknown
 * deployment. Whether anyone may see the deployment is the caller's check.
 */
export async function readPageSource(
  database: D1Database,
  deploymentId: string,
): Promise<{ coverPath: string | null } | null> {
  const row = await drizzle(database)
    .select({ coverPath: deployments.cover_path })
    .from(deployments)
    .where(eq(deployments.id, deploymentId))
    .get()
  return row ?? null
}

/** The cover of a deployment anyone may see now, or null for any other. */
export type PublicCover = Readonly<{
  /** The file of the deck that is its cover; null for its first slide. */
  path: string | null
  /** Where that file lies; null when the deck names one it does not have. */
  file: Readonly<{ objectKey: string; sha256: string }> | null
}>

export async function readPublicCover(
  database: D1Database,
  deploymentId: string,
): Promise<PublicCover | null> {
  const row = await drizzle(database)
    .select({
      path: deployments.cover_path,
      objectKey: uploadFiles.object_key,
      sha256: uploadFiles.sha256,
    })
    .from(decks)
    .innerJoin(
      deployments,
      and(
        eq(deployments.id, decks.public_deployment_id),
        eq(deployments.deck_id, decks.id),
        eq(deployments.state, 'ready'),
      ),
    )
    .leftJoin(
      uploadFiles,
      and(
        eq(uploadFiles.deployment_id, deployments.id),
        eq(uploadFiles.path, deployments.cover_path),
      ),
    )
    .where(and(eq(deployments.id, deploymentId), notHidden))
    .get()
  if (!row) return null
  const { path, objectKey, sha256 } = row
  return { path, file: objectKey && sha256 ? { objectKey, sha256 } : null }
}
