import { routeOf } from '@/zero/shared'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../auth/owner-middleware'
import { privatePage } from '../../site/private-page-routes'
import { readSharedDeployment } from '../../share/store'
import { langOf } from '../../site/lang'
import {
  reportFormBody,
  reportSignInBody,
  reportTitle,
} from '../../reports/pages'
import { parseReport } from '../../reports/report'
import { saveReport } from '../../reports/store'
import { targetOf, REPORT_PAGE_POLICY } from '../../reports/shared-routes'

export default defineHandler(csrf(), async (c) => {
  const form = await c.req.parseBody({ all: true })
  const target = targetOf(form.slide)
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
  const parsed = parseReport({ reason: form.reason, note: form.note })
  if (parsed.kind !== 'valid')
    return privatePage(
      c,
      title,
      reportFormBody(
        {
          slide: target.slide,
          embed: target.embed,
          reason: typeof form.reason === 'string' ? form.reason : '',
          note: typeof form.note === 'string' ? form.note : '',
          error: parsed.kind,
        },
        lang,
      ),
      400,
      'narrow',
      REPORT_PAGE_POLICY,
    )
  await saveReport(c.env.DB, {
    deckId: shared.deckId,
    deploymentId: shared.id,
    sharePath: target.slide,
    reason: parsed.reason,
    note: parsed.note,
    reporterUserId: owner.userId,
    now: Math.floor(Date.now() / 1000),
  })
  return c.redirect(
    routeOf('GET /reports/new', {
      query: { slide: target.slide, result: 'received' },
    }),
    303,
  )
})
