import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../auth/owner-middleware'
import { PAGE_POLICY } from '../../decks/pages'
import { privatePage } from '../../site/private-page-routes'
import { readSharedDeployment } from '../../share/store'
import { langOf } from '../../site/lang'
import {
  reportFormBody,
  reportReceivedBody,
  reportSignInBody,
  reportTitle,
} from '../../reports/pages'
import { targetOf, REPORT_PAGE_POLICY } from '../../reports/shared-routes'

export default defineHandler(async (c) => {
  const target = targetOf(c.req.query('slide'))
  if (!target) return c.notFound()
  const lang = langOf(c)
  const title = reportTitle(lang)
  const owner = await currentOwner(c)
  if (!owner)
    return privatePage(
      c,
      title,
      reportSignInBody(target.slide, lang),
      401,
      'narrow',
    )
  const shared = await readSharedDeployment(
    c.env.DB,
    target.handle,
    target.slug,
  )
  if (!shared) return c.notFound()
  const received = c.req.query('result') === 'received'
  const body = received
    ? reportReceivedBody(target.slide, lang)
    : reportFormBody(
        {
          slide: target.slide,
          embed: target.embed,
          reason: '',
          note: '',
          error: null,
        },
        lang,
      )
  return privatePage(
    c,
    title,
    body,
    200,
    'narrow',
    received ? PAGE_POLICY : REPORT_PAGE_POLICY,
  )
})
