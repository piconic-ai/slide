import {
  defineHandler,
  renderOperationsPage,
} from '../../operator/handler-shared-routes'
import { parseNoticeResult } from '../../operator/operations-maintenance-frame'

export default defineHandler((c) => {
  const result = parseNoticeResult(c.req.query('maintenance'))
  return renderOperationsPage(c, (frames) =>
    result === null ? {} : { maintenance: { ...frames.maintenance, result } },
  )
})
