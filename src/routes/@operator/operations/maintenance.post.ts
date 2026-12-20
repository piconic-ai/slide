import {
  defineHandler,
  sameOrigin,
  now,
  renderOperationsPage,
} from '../../../operator/handler-shared-routes'
import {
  parseNoticeForm,
  isShown,
  type NoticeForm,
} from '../../../maintenance/notice'
import { readNotice, saveNotice } from '../../../maintenance/notice-store'
import { noticeCache } from '../../../maintenance/notice-middleware'
import { readyView } from '../../../operator/operations-maintenance-frame'

/** A form field as text, and nothing else: a file or a list is not a value. */
const field = (value: unknown) =>
  typeof value === 'string' ? value.slice(0, 64) : ''

export default defineHandler(sameOrigin, async (c) => {
  const body = await c.req.parseBody()
  const form: NoticeForm = {
    startsAt: field(body.starts_at),
    endsAt: field(body.ends_at),
    reason: field(body.reason),
  }
  const at = now()
  const input = parseNoticeForm(form, at)
  if (input.kind === 'invalid') {
    const current = await readNotice(c.env.DB)
    return renderOperationsPage(
      c,
      () => ({
        maintenance: {
          ...readyView(current, current !== null && isShown(current, at)),
          form,
          problem: input.problem,
        },
      }),
      400,
    )
  }
  await saveNotice(c.env.DB, input.notice, at)
  noticeCache.forget()
  const result = input.soon ? 'saved_soon' : 'saved'
  return c.redirect(`/operations?maintenance=${result}#maintenance`, 303)
})
