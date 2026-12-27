import { routeOf } from '@/zero/shared'
import type { DayView } from './day-view'
import { activityPath, queryFields, type ActivityQuery } from './query'

export type MoreDays = Readonly<{
  days: readonly DayView[]
  /** The last of them where others follow; null where none do. */
  next: string | null
}>

/** The days after one that the page shows already (F54-AC13). */
export async function loadDays(
  query: ActivityQuery,
  after: string,
): Promise<MoreDays> {
  const { days: _, ...fields } = queryFields(query)
  const response = await fetch(
    routeOf('GET /api/activity/days', { query: { ...fields, after } }),
    { credentials: 'same-origin' },
  )
  if (!response.ok) throw new Error(`The days answered ${response.status}`)
  return response.json()
}

/**
 * Leaves in the address how many days are on the page, so that it shows as many
 * when it is read again (F54-AC12). What was asked for may come after the reader
 * has gone on: the address is of another page then.
 */
export function rememberDays(query: ActivityQuery, list: Element | undefined) {
  if (!list?.isConnected) return
  if (location.pathname !== routeOf('GET /my/activity')) return
  try {
    history.replaceState(history.state, '', activityPath(query))
  } catch {
    // A browser may limit how often: the page then comes back with less.
  }
}

/**
 * Where one goes on from a day whose note was taken away: from the day itself, or
 * from the next one that is still seen, or else from one before it.
 */
export function goOnFrom(day: Element | null | undefined) {
  const seen = (
    from: Element | null | undefined,
    step: 'nextElementSibling' | 'previousElementSibling',
  ) => {
    let one = from
    while (one && one.getClientRects().length === 0) one = one[step]
    return one
  }
  const on =
    seen(day, 'nextElementSibling') ?? seen(day, 'previousElementSibling')
  on?.querySelector('h2')?.focus({ preventScroll: true })
}
