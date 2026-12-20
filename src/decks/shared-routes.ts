import { frameAdvice } from '../external-slides/frame-policy'
import { z } from 'zod'
import {
  formatCursor,
  historyCursorSchema,
  historyEntrySchema,
  type HistoryEntry,
} from './history'
import { HISTORY_PAGE_SIZE } from './history-store'
import { ownDeckName, ownDeckSharePath } from './own-decks'
import { listOwnDecks } from './own-decks-store'
import type { Handle } from '../share/handle'
import type { DeckSlug } from './deck-id'
import type { Lang } from '../site/i18n'
import { sharePath } from '../share/path'
import { readTakedown } from '../publication/takedown-store'

// The deck was just read as live; one deleted in between shows no notice.
export const takedownOf = (
  takedown: Awaited<ReturnType<typeof readTakedown>>,
) => (takedown === 'missing' ? null : takedown)

export const now = () => Math.floor(Date.now() / 1000)

export const nextCursor = (page: readonly HistoryEntry[]) => {
  const last = page.at(-1)
  return page.length === HISTORY_PAGE_SIZE && last
    ? formatCursor({ createdAt: last.createdAt, id: last.deploymentId })
    : null
}

export const deckPathSchema = z.object({ deck: z.string() })

export type OwnDeckSummary = Awaited<ReturnType<typeof listOwnDecks>>[number]

export const deckNameOf = (
  summary: OwnDeckSummary | undefined,
  slug: DeckSlug,
) => (summary ? ownDeckName(summary) : slug)

/** Whether the slide is external, and the advice when its source refuses frames. */
export function sourceViewOf(
  summary: OwnDeckSummary | undefined,
  origin: string,
  lang: Lang,
) {
  if (!summary || !('external' in summary))
    return { source: 'hosted' as const, frameWarning: null }
  const refusal = summary.external.frameRefusal
  return {
    source: {
      kind: 'external' as const,
      published: summary.isPublic,
      url: summary.external.normalizedUrl,
    },
    frameWarning: refusal ? frameAdvice(refusal, origin, lang) : null,
  }
}

export function shareUrlOf(
  handle: Handle,
  summary: OwnDeckSummary | undefined,
  slug: DeckSlug,
  origin: string,
) {
  const path = summary
    ? ownDeckSharePath(handle, summary)
    : sharePath(handle, slug)
  return new URL(path, origin).href
}

// Second trial of defineHandler (#1372). requireOwner passed before the
// handler gives it the owner's type, so no factory is needed.
export const historyQuerySchema = z.object({
  before: historyCursorSchema.optional(),
})

export const historyPageSchema = z.strictObject({
  deployments: z.array(historyEntrySchema),
  nextCursor: z.string().nullable(),
})
