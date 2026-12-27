import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { readDays } from '../../../activity/activity-shared-routes'
import { dayViewSchema } from '../../../activity/day-view'
import { DAYS_STEP, parseActivityQuery } from '../../../activity/query'
import { requireOwner } from '../../../auth/owner-middleware'

/** The days that "show more" puts under those of the activity (F54-AC13). */
export default defineHandler({
  query: z.object({
    kind: z.string().optional(),
    q: z.string().optional(),
    after: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  response: z.strictObject({
    days: z.array(dayViewSchema),
    next: z.string().nullable(),
  }),
})(requireOwner, async (c, { query }) => {
  c.header('Cache-Control', 'private, no-store')
  const { days, next } = await readDays(
    c,
    c.get('owner'),
    parseActivityQuery(query),
    DAYS_STEP,
    query.after,
  )
  return { days, next }
})
