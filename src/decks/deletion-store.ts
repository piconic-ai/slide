import {
  type SQL,
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  notExists,
  or,
  sql,
} from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import {
  accounts,
  articleCitations,
  authorshipDisputes,
  articles,
  citations,
  contentSessions,
  decks,
  externalSlides,
  deployments,
  follows,
  communityFollows,
  invitedEmails,
  mutes,
  stickyNotes,
  blocks,
  notificationOptOuts,
  notifications,
  translationOptOuts,
  previewLaunches,
  profileLinks,
  profilePictures,
  profiles,
  purgedPrefixes,
  relatedLinks,
  relatedLinkEvents,
  reports,
  suspensions,
  uploadFiles,
} from '../db/schema'
import { authSession, authUser } from '../db/auth-schema'
import { OPEN_SIGNUP_INVITER } from '../auth/signup-mode'
import { releaseHandleSteps } from '../handles/store'
import { releaseInvisibleDeckTranslationSteps } from '../translations/deck-link-store'
import { START_WINDOW_SECONDS, type UploadLimits } from '../uploads/limits'

export type DeletionResult = 'deleted' | 'not_found'

/**
 * The statements that mark the target's decks deleted and stop everything
 * that could still read or change them: delivery, owner-only viewing,
 * uploads, and publication. The steps after the mark act only on the owner's
 * deleted decks, so a foreign or unknown deck changes nothing, and repeating
 * them is harmless.
 */
export function deletionSteps(
  db: DrizzleD1Database,
  ofTarget: SQL,
  now: number,
) {
  const deletedDecks = db
    .select({ id: decks.id })
    .from(decks)
    .where(and(ofTarget, isNotNull(decks.deleted_at)))
  const deletedDeployments = db
    .select({ id: deployments.id })
    .from(deployments)
    .where(inArray(deployments.deck_id, deletedDecks))
  return [
    db
      .update(decks)
      .set({
        deleted_at: now,
        public_deployment_id: null,
        resume_deployment_id: null,
        paused_at: null,
        // A publication change decided before the deletion no longer lands.
        revision: sql`${decks.revision} + 1`,
        change_id: crypto.randomUUID(),
      })
      .where(and(ofTarget, isNull(decks.deleted_at))),
    ...releaseInvisibleDeckTranslationSteps(db, ofTarget),
    // No other claimant can take over a registration after it has disappeared.
    db
      .update(authorshipDisputes)
      .set({ status: 'rejected' })
      .where(
        and(
          inArray(authorshipDisputes.deck_id, deletedDecks),
          eq(authorshipDisputes.status, 'pending'),
        ),
      ),
    // A deleted deck can no longer be acted on, so its reports go with it.
    db.delete(reports).where(inArray(reports.deck_id, deletedDecks)),
    // Related links belong to the deck, so they go with it at once, after
    // their ties to events (an event itself stays: its page is then gone).
    db
      .delete(relatedLinkEvents)
      .where(
        inArray(
          relatedLinkEvents.link_id,
          db
            .select({ id: relatedLinks.id })
            .from(relatedLinks)
            .where(inArray(relatedLinks.deck_id, deletedDecks)),
        ),
      ),
    db.delete(relatedLinks).where(inArray(relatedLinks.deck_id, deletedDecks)),
    // Its article is gone at once, and with it what the article cited.
    db
      .delete(articleCitations)
      .where(inArray(articleCitations.deck_id, deletedDecks)),
    db.delete(articles).where(inArray(articles.deck_id, deletedDecks)),
    db
      .delete(contentSessions)
      .where(inArray(contentSessions.deployment_id, deletedDeployments)),
    db
      .delete(previewLaunches)
      .where(inArray(previewLaunches.deployment_id, deletedDeployments)),
    db
      .update(deployments)
      .set({ state: 'expired', lease_id: null, lease_until: null })
      .where(
        and(
          inArray(deployments.deck_id, deletedDecks),
          eq(deployments.state, 'uploading'),
        ),
      ),
  ] as const
}

/**
 * Marks the owner's deck deleted and stops everything that uses it, in one
 * transaction. Its objects and rows are removed later by
 * `purgeDeletedDecks`. Repeating the call for a deleted deck succeeds.
 */
export async function markDeckDeleted(
  database: D1Database,
  input: Readonly<{ deckId: string; ownerUserId: string; now: number }>,
): Promise<DeletionResult> {
  const { deckId, ownerUserId, now } = input
  const db = drizzle(database)
  await db.batch(
    deletionSteps(
      db,
      and(eq(decks.id, deckId), eq(decks.owner_user_id, ownerUserId))!,
      now,
    ),
  )
  const row = await db
    .select({ id: decks.id })
    .from(decks)
    .where(
      and(
        eq(decks.id, deckId),
        eq(decks.owner_user_id, ownerUserId),
        isNotNull(decks.deleted_at),
      ),
    )
    .get()
  return row ? 'deleted' : 'not_found'
}

/**
 * Deletes the account: marks every deck of the owner deleted, as
 * `markDeckDeleted` does, ends all of the owner's sign-in sessions and drops
 * the handle, in one transaction. A sign-in afterwards starts with no decks.
 */
export async function markAccountDeleted(
  database: D1Database,
  input: Readonly<{ ownerUserId: string; now: number }>,
): Promise<void> {
  const { ownerUserId, now } = input
  const db = drizzle(database)
  await db.batch([
    ...deletionSteps(db, eq(decks.owner_user_id, ownerUserId), now),
    db
      .delete(follows)
      .where(
        or(
          eq(follows.follower_user_id, ownerUserId),
          eq(follows.followee_user_id, ownerUserId),
        ),
      ),
    // The communities they followed lose them as followers (F31-AC15).
    db
      .delete(communityFollows)
      .where(eq(communityFollows.user_id, ownerUserId)),
    db
      .delete(notifications)
      .where(
        or(
          eq(notifications.recipient_user_id, ownerUserId),
          eq(notifications.actor_user_id, ownerUserId),
        ),
      ),
    db
      .delete(notificationOptOuts)
      .where(eq(notificationOptOuts.user_id, ownerUserId)),
    db
      .delete(translationOptOuts)
      .where(eq(translationOptOuts.user_id, ownerUserId)),
    db.delete(stickyNotes).where(eq(stickyNotes.user_id, ownerUserId)),
    db
      .delete(mutes)
      .where(
        or(
          eq(mutes.muter_user_id, ownerUserId),
          eq(mutes.muted_user_id, ownerUserId),
        ),
      ),
    db
      .delete(blocks)
      .where(
        or(
          eq(blocks.blocker_user_id, ownerUserId),
          eq(blocks.blocked_user_id, ownerUserId),
        ),
      ),
    db.delete(authSession).where(eq(authSession.userId, ownerUserId)),
    // The row the service made when they signed up while sign-up was open
    // holds their address, so it goes with them; an invitation the operator
    // made stays. It goes before the user row that names the address.
    db
      .delete(invitedEmails)
      .where(
        and(
          eq(invitedEmails.invited_by, OPEN_SIGNUP_INVITER),
          inArray(
            invitedEmails.email,
            db
              .select({ email: authUser.email })
              .from(authUser)
              .where(eq(authUser.id, ownerUserId)),
          ),
        ),
      ),
    // The sign-in record goes too, unless the person is suspended: it keeps
    // their id for the same address, so signing in again finds the
    // suspension (F17-AC30). Provisional; see the design note's open items.
    db
      .delete(authUser)
      .where(
        and(
          eq(authUser.id, ownerUserId),
          notExists(
            db
              .select({ id: suspensions.user_id })
              .from(suspensions)
              .where(eq(suspensions.user_id, ownerUserId)),
          ),
        ),
      ),
    // A later sign-in starts with no handle and chooses one again. The
    // handle stays out of reach for 90 days (F30-AC4).
    ...releaseHandleSteps(db, {
      owner: { kind: 'person', id: ownerUserId },
      now,
    }),
    db.delete(accounts).where(eq(accounts.user_id, ownerUserId)),
    db.delete(profiles).where(eq(profiles.user_id, ownerUserId)),
    db.delete(profileLinks).where(eq(profileLinks.user_id, ownerUserId)),
    db.delete(profilePictures).where(eq(profilePictures.user_id, ownerUserId)),
  ])
}

// Each deployment or prefix takes one R2 list, a few R2 deletes, and one D1
// batch, so a run stays well inside the per-invocation subrequest limit.
const PURGE_BATCH = 10
// A write can finish at any time after it passed its lease check, so a
// purged prefix is listed again on this provisional cadence, and forgotten
// once no realistic write can still land.
const PREFIX_RESWEEP_SECONDS = 7 * 24 * 60 * 60
const PREFIX_KEEP_SECONDS = 30 * 24 * 60 * 60

/**
 * How long a deleted deck is kept before its rows are purged. The rows still
 * count toward the owner's start and refusal windows, so they stay until the
 * window has passed; the orphan grace lets a receive that passed its checks
 * before the deletion finish writing.
 */
export function purgeDelaySeconds(limits: UploadLimits): number {
  return Math.max(limits.orphanGraceSeconds, START_WINDOW_SECONDS)
}

export type PurgeSummary = Readonly<{
  deployments: number
  decks: number
  resweptPrefixes: number
  deletedObjects: number
  failed: number
}>

async function deleteObjects(bucket: R2Bucket, prefix: string) {
  let deleted = 0
  // Deleting shrinks the listing, so each round lists from the start.
  for (;;) {
    const page = await bucket.list({ prefix })
    if (!page.objects.length) return deleted
    await bucket.delete(page.objects.map(({ key }) => key))
    deleted += page.objects.length
  }
}

async function purgeDeployment(env: Env, deploymentId: string, now: number) {
  const deleted = await deleteObjects(env.UPLOADS, `${deploymentId}/`)
  const db = drizzle(env.DB)
  // Rows go only after the objects, so a failed delete is found again. The
  // prefix is remembered in the same transaction as the rows go.
  await db.batch([
    db
      .insert(purgedPrefixes)
      .values({
        deployment_id: deploymentId,
        purged_at: now,
        sweep_after: now + PREFIX_RESWEEP_SECONDS,
      })
      .onConflictDoNothing(),
    db
      .delete(contentSessions)
      .where(eq(contentSessions.deployment_id, deploymentId)),
    db
      .delete(previewLaunches)
      .where(eq(previewLaunches.deployment_id, deploymentId)),
    db.delete(uploadFiles).where(eq(uploadFiles.deployment_id, deploymentId)),
    db.delete(citations).where(eq(citations.deployment_id, deploymentId)),
    db.delete(deployments).where(eq(deployments.id, deploymentId)),
  ])
  return deleted
}

async function resweepPrefix(
  env: Env,
  prefix: Readonly<{ deployment_id: string; purged_at: number }>,
  now: number,
) {
  const deleted = await deleteObjects(env.UPLOADS, `${prefix.deployment_id}/`)
  const db = drizzle(env.DB)
  const where = eq(purgedPrefixes.deployment_id, prefix.deployment_id)
  await (now - prefix.purged_at >= PREFIX_KEEP_SECONDS
    ? db.delete(purgedPrefixes).where(where).run()
    : db
        .update(purgedPrefixes)
        .set({ sweep_after: now + PREFIX_RESWEEP_SECONDS })
        .where(where)
        .run())
  return deleted
}

function logFailure(deploymentId: string, error: unknown) {
  console.error(
    JSON.stringify({
      event: 'deck_purge_failed',
      deploymentId,
      name: error instanceof Error ? error.name : 'unknown',
    }),
  )
}

/** Runs each task, counting failures instead of stopping the batch. */
async function runEach<T>(
  items: readonly T[],
  id: (item: T) => string,
  task: (item: T) => Promise<number>,
) {
  let done = 0
  let deleted = 0
  let failed = 0
  for (const item of items) {
    try {
      deleted += await task(item)
      done++
    } catch (error) {
      failed++
      logFailure(id(item), error)
    }
  }
  return { done, deleted, failed }
}

/**
 * Removes the objects and rows of decks deleted at least `delaySeconds` ago
 * (see `purgeDelaySeconds`), a bounded number of deployments per run, and
 * lists purged prefixes again for objects written late. A deck row goes
 * last, once none of its deployments remain; any failure is retried by the
 * next run.
 */
export async function purgeDeletedDecks(
  env: Env,
  now: number,
  delaySeconds: number,
): Promise<PurgeSummary> {
  const db = drizzle(env.DB)
  const settled = and(
    isNotNull(decks.deleted_at),
    lte(decks.deleted_at, now - delaySeconds),
  )
  const targets = await db
    .select({ id: deployments.id })
    .from(deployments)
    .innerJoin(decks, eq(decks.id, deployments.deck_id))
    .where(settled)
    .orderBy(asc(decks.deleted_at), asc(deployments.id))
    .limit(PURGE_BATCH)
    .all()
  const purged = await runEach(
    targets,
    ({ id }) => id,
    ({ id }) => purgeDeployment(env, id, now),
  )
  const prefixes = await db
    .select({
      deployment_id: purgedPrefixes.deployment_id,
      purged_at: purgedPrefixes.purged_at,
    })
    .from(purgedPrefixes)
    .where(lte(purgedPrefixes.sweep_after, now))
    .orderBy(asc(purgedPrefixes.sweep_after))
    .limit(PURGE_BATCH)
    .all()
  const reswept = await runEach(
    prefixes,
    (prefix) => prefix.deployment_id,
    (prefix) => resweepPrefix(env, prefix, now),
  )
  const empty = sql`NOT EXISTS (SELECT 1 FROM ${deployments}
    WHERE ${deployments.deck_id} = ${decks.id})`
  const removed = await db.batch([
    // A reader's sticky note keeps the title and author it was stuck with, but
    // an operator's takedown must keep hiding them once the deck's row, which
    // holds the takedown, is gone: the copy is blanked (F48-AC29).
    db
      .update(stickyNotes)
      .set({ slide_title: '', author_handle: '' })
      .where(
        inArray(
          stickyNotes.deck_id,
          db
            .select({ id: decks.id })
            .from(decks)
            .where(and(settled, empty, isNotNull(decks.hidden_at))),
        ),
      ),
    // The same for the notes on an author's registered external slide.
    db
      .update(stickyNotes)
      .set({ slide_title: '', author_handle: '' })
      .where(
        and(
          eq(stickyNotes.target_kind, 'external'),
          inArray(
            stickyNotes.external_url,
            db
              .select({ url: externalSlides.normalized_url })
              .from(externalSlides)
              .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
              .where(and(settled, empty, isNotNull(decks.hidden_at))),
          ),
        ),
      ),
    // None is expected after the deletion; a row left here would block the
    // deck's removal through its foreign key.
    db
      .delete(reports)
      .where(
        inArray(
          reports.deck_id,
          db.select({ id: decks.id }).from(decks).where(and(settled, empty)),
        ),
      ),
    db.delete(decks).where(and(settled, empty)),
  ])
  return {
    deployments: purged.done,
    decks: removed[removed.length - 1].meta.changes,
    resweptPrefixes: reswept.done,
    deletedObjects: purged.deleted + reswept.deleted,
    failed: purged.failed + reswept.failed,
  }
}
