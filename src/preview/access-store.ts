import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { invitedUserIds } from '../db/invitation-schema'
import { hashToken } from '../auth/owner-session'
import { contentSessions, decks, deployments, uploadFiles } from '../db/schema'
import type { AccessFacts } from './access'
import { notHidden } from '../publication/takedown-store'

const sessionSchema = z
  .object({ expiresAt: z.number().int(), hardExpiresAt: z.number().int() })
  .optional()

const fileSchema = z
  .object({
    objectKey: z.string(),
    mediaType: z.string(),
    sha256: z.string(),
  })
  .optional()

/** The stored object of a received file of the deployment. */
type DeployedFile = NonNullable<z.infer<typeof fileSchema>>

/**
 * Reads, in one batch, whether the deployment is public, whether the
 * presented session is a live session of the person who owns the deck now
 * and is still invited, and the stored object of the requested file. The
 * first two read the deck's current state, never a cached decision. The
 * file row rides along so a file costs one trip to D1 (F51-AC7); the caller
 * uses it only once access is decided.
 */
export async function readAccessFacts(
  database: D1Database,
  input: Readonly<{
    deploymentId: string
    sessionToken: string | null
    now: number
    /** The requested file, or null when the path names none. */
    path: string | null
  }>,
): Promise<
  AccessFacts & { sessionHash: string | null; file: DeployedFile | null }
> {
  const { deploymentId, sessionToken, now, path } = input
  const sessionHash = sessionToken ? await hashToken(sessionToken) : null
  const db = drizzle(database)
  const [publicRows, sessionRows, fileRows] = await db.batch([
    db
      .select({ id: deployments.id })
      .from(deployments)
      .innerJoin(decks, eq(decks.public_deployment_id, deployments.id))
      .where(
        and(
          eq(deployments.id, deploymentId),
          eq(deployments.deck_id, decks.id),
          eq(deployments.state, 'ready'),
          isNull(decks.deleted_at),
          notHidden,
        ),
      ),
    db
      .select({
        expiresAt: contentSessions.expires_at,
        hardExpiresAt: contentSessions.hard_expires_at,
      })
      .from(contentSessions)
      .innerJoin(deployments, eq(deployments.id, contentSessions.deployment_id))
      .innerJoin(decks, eq(decks.id, deployments.deck_id))
      .where(
        and(
          eq(contentSessions.token_hash, sessionHash ?? ''),
          eq(contentSessions.deployment_id, deploymentId),
          eq(contentSessions.owner_user_id, decks.owner_user_id),
          inArray(decks.owner_user_id, invitedUserIds(db)),
          eq(deployments.state, 'ready'),
          isNull(decks.deleted_at),
          notHidden,
          gt(contentSessions.expires_at, now),
        ),
      ),
    db
      .select({
        objectKey: uploadFiles.object_key,
        mediaType: uploadFiles.media_type,
        sha256: uploadFiles.sha256,
      })
      .from(uploadFiles)
      .where(
        and(
          eq(uploadFiles.deployment_id, deploymentId),
          // No stored path is empty, so no path matches no row.
          eq(uploadFiles.path, path ?? ''),
          sql`${uploadFiles.object_key} IS NOT NULL`,
        ),
      )
      .limit(1),
  ])
  return {
    isPublic: publicRows.length > 0,
    session: sessionSchema.parse(sessionRows[0]) ?? null,
    presentedSession: sessionToken !== null,
    sessionHash,
    file: fileSchema.parse(fileRows[0]) ?? null,
  }
}
