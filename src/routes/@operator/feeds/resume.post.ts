import {
  defineHandler,
  sameOrigin,
  done,
} from '../../../operator/handler-shared-routes'
import { lumaFeedTarget } from '../../../feeds/luma-url'
import { resumedRecord } from '../../../feeds/schedule'
import { readFeedRecord, writeFeedRecord } from '../../../feeds/store'

export default defineHandler(sameOrigin, async (c) => {
  const form = await c.req.parseBody()
  const url = typeof form.url === 'string' ? lumaFeedTarget(form.url) : null
  if (url === null) return c.redirect(done('feed_not_stopped'), 303)
  const record = await readFeedRecord(c.env.DB, url)
  if (record.state.kind !== 'stopped')
    return c.redirect(done('feed_not_stopped'), 303)
  await writeFeedRecord(
    c.env.DB,
    resumedRecord(record, Math.floor(Date.now() / 1000)),
  )
  return c.redirect(done('feed_resumed'), 303)
})
