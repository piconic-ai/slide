import type { Context } from 'hono'
import type { Owner } from '../auth/owner-session'
import { readKeptTitles } from '../share/kept-titles-store'
import { langOf } from '../site/lang'
import { daysOf, gatheringsByDay, takeDays } from './activity'
import { readDeeds } from './activity-store'
import { dayView, showsMemos, slidesOn } from './day-view'
import type { ActivityQuery } from './query'

/** Some days of what the owner did, as the page draws them, after one if any. */
export async function readDays<E extends { Bindings: Env }>(
  c: Context<E>,
  owner: Owner,
  query: ActivityQuery,
  most: number,
  after?: string,
) {
  const { deeds, presentedAt } = await readDeeds(c.env.DB, {
    userId: owner.userId,
    origin: c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
  })
  const { days, more } = takeDays(daysOf(deeds, query), most, after)
  const gatherings = gatheringsByDay(deeds.notes, presentedAt)
  const lang = langOf(c)
  const how = {
    presentedAt,
    titles: await readKeptTitles(c.env, days.flatMap(slidesOn), lang),
    memos: showsMemos(query),
    lang,
    now: Date.now(),
  }
  return {
    deeds,
    days: days.map((day) =>
      dayView(day, {
        ...how,
        place: gatherings.get(day.key) ?? null,
      }),
    ),
    next: more ? days.at(-1)!.key : null,
  }
}
