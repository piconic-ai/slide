import {
  defineHandler,
  sameOrigin,
} from '../../../../operator/handler-shared-routes'
import { clearNotice } from '../../../../maintenance/notice-store'
import { noticeCache } from '../../../../maintenance/notice-middleware'

export default defineHandler(sameOrigin, async (c) => {
  const had = await clearNotice(c.env.DB)
  noticeCache.forget()
  const result = had ? 'cleared' : 'nothing_to_clear'
  return c.redirect(`/operations?maintenance=${result}#maintenance`, 303)
})
