import { z } from 'zod'
import { deploymentRowSchema, type Deployment } from '../db/schema'

/** How many unreceived paths one history entry lists. */
export const MISSING_PATHS_SHOWN = 20

export type FileProgress = Readonly<{
  total: number
  received: number
  /** Unreceived paths, sorted, at most MISSING_PATHS_SHOWN of them. */
  missing: readonly string[]
}>

export type HistoryState = Deployment['state']

// The shape of a history entry the API returns. Responses are checked
// against it, so it holds no transforms or defaults.
export const historyEntrySchema = z.strictObject({
  deploymentId: z.string(),
  /** Where the version was sent from. */
  source: deploymentRowSchema.shape.source,
  state: deploymentRowSchema.shape.state,
  createdAt: z.number().int(),
  readyAt: z.number().int().nullable(),
  failureReason: z.string().nullable(),
  totalBytes: z.number().int(),
  files: z.strictObject({
    total: z.number().int(),
    received: z.number().int(),
    missing: z.array(z.string()),
    missingNotShown: z.number().int(),
  }),
})
export type HistoryEntry = Readonly<z.infer<typeof historyEntrySchema>>

/**
 * An uploading session past its expiry is shown as expired even before the
 * cleanup job records it, so history never shows a dead session as active.
 */
export function historyState(
  row: Pick<Deployment, 'state' | 'expires_at'>,
  now: number,
): HistoryState {
  return row.state === 'uploading' && row.expires_at <= now
    ? 'expired'
    : row.state
}

export function historyEntry(
  row: Deployment,
  progress: FileProgress,
  now: number,
): HistoryEntry {
  const state = historyState(row, now)
  // Missing files only explain sessions that did not finish receiving.
  const unfinished = state === 'uploading' || state === 'expired'
  const missing = unfinished
    ? progress.missing.slice(0, MISSING_PATHS_SHOWN)
    : []
  const missingCount = unfinished ? progress.total - progress.received : 0
  return {
    deploymentId: row.id,
    source: row.source,
    state,
    createdAt: row.created_at,
    readyAt: row.ready_at,
    failureReason: row.failure_reason,
    totalBytes: row.total_bytes,
    files: {
      total: progress.total,
      received: progress.received,
      missing,
      missingNotShown: Math.max(0, missingCount - missing.length),
    },
  }
}

/** Position after which the next history page starts. */
export type HistoryCursor = Readonly<{ createdAt: number; id: string }>

export function formatCursor(cursor: HistoryCursor): string {
  return `${cursor.createdAt}.${cursor.id}`
}

export function parseCursor(value: string): HistoryCursor | null {
  const match = /^(\d{1,15})\.([A-Za-z0-9-]{1,64})$/.exec(value)
  return match ? { createdAt: Number(match[1]), id: match[2] as string } : null
}

/** A `before` query value, parsed to the cursor it names. */
export const historyCursorSchema = z.string().transform((value, ctx) => {
  const cursor = parseCursor(value)
  if (cursor) return cursor
  ctx.addIssue({ code: 'custom', message: 'Invalid cursor' })
  return z.NEVER
})
