import { defineHandler, now } from '../../operator/handler-shared-routes'
import { csvOf } from '../../metrics/csv'
import { readMetricsFrame } from '../../metrics/frame-routes'
import { dayOf } from '../../metrics/day'

export default defineHandler(async (c) => {
  const at = now()
  const { table } = await readMetricsFrame(c.env, at)
  // A byte order mark first, so that a spreadsheet reads the Japanese as UTF-8.
  return c.body(`﻿${csvOf(table)}`, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="metrics-${dayOf(at)}.csv"`,
    'X-Content-Type-Options': 'nosniff',
  })
})
