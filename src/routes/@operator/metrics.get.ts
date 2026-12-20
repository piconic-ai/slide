import { defineHandler, now } from '../../operator/handler-shared-routes'
import { readMetricsFrame } from '../../metrics/frame-routes'
import { metricsPage } from '../../operator/metrics-page'
import { OPERATOR_PAGE_POLICY } from '../../operator/pages'

export default defineHandler(async (c) =>
  c.html(
    metricsPage({
      operator: c.get('operator'),
      weekly: await readMetricsFrame(c.env, now()),
    }),
    200,
    { 'Content-Security-Policy': OPERATOR_PAGE_POLICY },
  ),
)
