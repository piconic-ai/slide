import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { isHelpAim } from '../../../help/aims'
import { HELP_PAGE_POLICY, helpAimPage } from '../../../help/pages'
import { viewOf, View, views, pageHeaders } from '../../../help/shared-routes'

export const early = true

export default defineHandler({ param: z.object({ aim: z.string() }) })(async (
  c,
  { param },
) => {
  const aim = param.aim
  if (!isHelpAim(aim)) return c.notFound()
  const url = new URL(c.req.url)
  const view = viewOf(c)
  return c.html(
    await helpAimPage(c, aim, view.catalog, view.numbers),
    200,
    pageHeaders(c.env.PUBLIC_ORIGIN, url, HELP_PAGE_POLICY),
  )
})
