import type { Context } from 'hono'
import { afterAnswer } from '../app/after-answer'
import type { Owner } from '../auth/owner-session'
import { readKeptSlides } from '../share/kept-list-store'
import { langOf } from '../site/lang'
import { readShownWords } from '../translations/words-shared-routes'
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
  const places = new Map(days.map(({ key }) => [key, gatherings.get(key)]))
  const name = [
    ...[...places.values()].flatMap((place) => (place ? [place.name] : [])),
    ...days.flatMap(({ follows }) =>
      follows.flatMap((one) => (one.kind === 'community' ? [one.name] : [])),
    ),
  ]
  const [kept, words] = await Promise.all([
    readKeptSlides(
      c.env,
      days.flatMap((day) => slidesOn(day, presentedAt)),
      lang,
    ),
    readShownWords(c.env, afterAnswer(c), { name }, lang),
  ])
  const how = {
    presentedAt,
    kept,
    words,
    memos: showsMemos(query),
    lang,
    now: Date.now(),
  }
  return {
    deeds,
    days: days.map((day) =>
      dayView(day, {
        ...how,
        place: places.get(day.key) ?? null,
      }),
    ),
    next: more ? days.at(-1)!.key : null,
  }
}
