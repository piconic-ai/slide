import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import type { StreamPage } from '../translations/stream-caps'
import { chunkPages } from '../translations/stream-chunks'
import type { StreamEvent } from '../translations/stream-events'

export const STREAM_DEADLINE_MS = 30_000

type Current = Readonly<{ id: string; page: number }>
type Live = Current & { since: number }
export type Display =
  | { kind: 'idle' }
  | (Live & { kind: 'extracting'; deadline: number })
  | (Live & { kind: 'waiting'; key: string })
  | (Live & { kind: 'applying'; key: string; deadline: number })
  | (Current & { kind: 'shown'; key: string })
  | (Current & { kind: 'excluded' | 'failed' | 'timeout' })

type DisplayEvent = Current &
  (
    | { kind: 'ask' | 'leave' | 'excluded' | 'failed' | 'check' | 'shown' }
    | { kind: 'send' | 'apply'; key: string }
  )

function extracting(
  state: Display,
  { id, page }: Current,
  now: number,
): Display {
  if (state.kind !== 'idle' && state.id === id) return state
  const same = 'since' in state && state.page === page
  const since = same ? state.since : now
  const deadline =
    same && state.kind === 'extracting'
      ? state.deadline
      : now + STREAM_DEADLINE_MS
  return { kind: 'extracting', id, page, since, deadline }
}

export function nextDisplay(
  state: Display,
  event: DisplayEvent,
  now: number,
): Display {
  const { id, page } = event
  if (event.kind === 'ask') return extracting(state, event, now)
  if (state.kind === 'idle' || state.id !== id || state.page !== page)
    return state
  if (event.kind === 'leave') return { kind: 'idle' }
  if (!('since' in state)) return state
  if ('deadline' in state && now >= state.deadline)
    return { kind: 'timeout', id, page }
  if (event.kind === 'failed') return { kind: 'failed', id, page }
  return progress(state, event, now)
}

function progress(
  state: Extract<Display, Live>,
  event: DisplayEvent,
  now: number,
): Display {
  const { id, page, since } = state
  if (state.kind !== 'applying' && event.kind === 'excluded')
    return { kind: 'excluded', id, page }
  if (state.kind === 'extracting' && event.kind === 'send')
    return { kind: 'waiting', id, page, since, key: event.key }
  if (
    state.kind === 'waiting' &&
    event.kind === 'apply' &&
    state.key === event.key
  )
    return { ...state, kind: 'applying', deadline: now + STREAM_DEADLINE_MS }
  if (state.kind === 'applying' && event.kind === 'shown')
    return { kind: 'shown', id, page, key: state.key }
  return state
}

export function displayGate(state: Display): boolean | 'clear' {
  if ('since' in state) return true
  return state.kind === 'idle' || state.kind === 'excluded' ? 'clear' : false
}

export type Rank = 'current' | 'visible' | 'near'
export type Demand = Readonly<{
  page: number
  rank: Rank
  visit: number
  token: number
}>
export type Failure =
  | { kind: 'http'; status: number }
  | {
      kind:
        | 'page'
        | 'mismatch'
        | 'network'
        | 'incomplete'
        | 'timeout'
        | 'aborted'
    }

type Subscribers = { subscribers: readonly Demand[] }
type Pending = Subscribers & {
  kind: 'pending'
  batch: number
  page: number
  count: number
  visit: number
}
export type Entry =
  | (Subscribers & { kind: 'queued'; input: StreamPage })
  | Pending
  | { kind: 'translated'; texts: readonly string[] }
  | { kind: 'skipped' }
  | { kind: 'failed'; visit: number; reason: Failure }

export type Batch = Readonly<{
  id: number
  keys: ReadonlyMap<number, string>
  deadline: number
}>
type Entries = ReadonlyMap<string, Entry>
const priority = { current: 0, visible: 1, near: 2 }

// The original sentence sequence identifies the work, even across page numbers.
export function pendingPage(entries: Entries, key: string, page?: number) {
  const entry = entries.get(key)
  if (entry?.kind !== 'pending') return undefined
  const number = page ?? entry.page
  return Number.isSafeInteger(number) && number > 0 ? number : undefined
}

// Only the main viewer's existing visit argument can advance a generation.
// Other frames report a deliberate return to the shared source instead.
export function retryVisit(shared: number, rank: Rank, visit = 0) {
  return rank === 'current' && Number.isSafeInteger(visit) && visit > shared
    ? visit
    : shared
}

export function enqueue(
  entry: Entry | undefined,
  input: StreamPage,
  demand: Demand,
): Entry {
  if (!entry) return { kind: 'queued', input, subscribers: [demand] }
  if (entry.kind !== 'queued' && entry.kind !== 'pending') return entry
  const others = entry.subscribers.filter((s) => s.token !== demand.token)
  const subscribers = [...others, demand].sort(
    (a, b) => priority[a.rank] - priority[b.rank],
  )
  if (entry.kind === 'pending')
    return { ...entry, subscribers, visit: Math.max(entry.visit, demand.visit) }
  return { ...entry, subscribers }
}

export function detach(entry: Entry, token: number): Entry | undefined {
  if (entry.kind !== 'queued' && entry.kind !== 'pending') return entry
  const subscribers = entry.subscribers.filter((s) => s.token !== token)
  if (!subscribers.length && entry.kind === 'queued') return undefined
  return { ...entry, subscribers }
}

// A visit advances only on navigation or a deliberate return to automatic translation.
export function revisit(entry: Entry, visit: number): Entry | undefined {
  return entry.kind === 'failed' && entry.visit < visit ? undefined : entry
}

function candidates(entries: Entries) {
  const queue: (Subscribers & {
    key: string
    rank: Rank
    input: StreamPage
  })[] = []
  for (const [key, entry] of entries) {
    if (entry.kind !== 'queued') continue
    const { rank, page } = entry.subscribers[0]
    queue.push({
      key,
      rank,
      input: { ...entry.input, page },
      subscribers: entry.subscribers,
    })
  }
  queue.sort((a, b) => priority[a.rank] - priority[b.rank])
  // Different frames can still need different texts at the same page number.
  const unique = new Map<number, (typeof queue)[number]>()
  for (const item of queue) {
    if (!unique.has(item.input.page)) unique.set(item.input.page, item)
  }
  return unique
}

function subscribed(entries: Entries, batch: Batch) {
  return [...batch.keys.values()].some((key) => {
    const item = entries.get(key)
    return (
      item?.kind === 'pending' &&
      item.batch === batch.id &&
      item.subscribers.length > 0
    )
  })
}

export function nextChunk(
  entries: Entries,
  active: readonly Batch[],
  caps: ReceiveCaps,
  id: number,
  deadline: number,
) {
  const queue = candidates(entries)
  const { chunks, dropped } = chunkPages(
    [...queue.values()].map((item) => item.input),
    caps,
  )
  const next = new Map(entries)
  for (const page of dropped)
    next.set(queue.get(page)!.key, { kind: 'skipped' })
  const pages = chunks[0]
  if (!pages || (active.length && queue.get(pages[0].page)!.rank !== 'current'))
    return { kind: 'wait', entries: next } as const
  if (active.length >= 2) {
    const idle = active.find((batch) => !subscribed(entries, batch))
    return idle
      ? ({ kind: 'cancel', entries: next, id: idle.id } as const)
      : ({ kind: 'wait', entries: next } as const)
  }
  const keys = new Map<number, string>()
  for (const { page, sentences } of pages) {
    const { key, subscribers } = queue.get(page)!
    keys.set(page, key)
    const visit = Math.max(...subscribers.map((s) => s.visit))
    next.set(key, {
      kind: 'pending',
      batch: id,
      page,
      count: sentences.length,
      subscribers,
      visit,
    })
  }
  return {
    kind: 'start',
    entries: next,
    pages,
    batch: { id, deadline, keys },
  } as const
}

export function finish(
  entry: Entry,
  batch: Batch,
  reason: Failure = { kind: 'incomplete' },
): Entry {
  return entry.kind === 'pending' && entry.batch === batch.id
    ? { kind: 'failed', visit: entry.visit, reason }
    : entry
}

export function accept(
  entries: Entries,
  batch: Batch,
  event: Extract<StreamEvent, { event: 'page' }>,
  target: Lang,
  now: number,
): Entries {
  const key = batch.keys.get(event.page)
  if (key === undefined || now >= batch.deadline) return entries
  const entry = entries.get(key)
  if (
    entry?.kind !== 'pending' ||
    entry.batch !== batch.id ||
    entry.page !== event.page
  )
    return entries
  const next = new Map(entries)
  switch (event.status) {
    case 'translated':
      return next.set(
        key,
        event.source !== target && event.texts.length === entry.count
          ? { kind: 'translated', texts: event.texts }
          : finish(entry, batch, { kind: 'mismatch' }),
      )
    case 'skipped':
      return next.set(key, { kind: 'skipped' })
    case 'failed':
      return next.set(key, finish(entry, batch, { kind: 'page' }))
  }
}
