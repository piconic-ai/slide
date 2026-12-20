import { routeOf } from '@/zero/shared'
import { csrf } from 'hono/csrf'
import { z } from 'zod'
import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../../auth/owner-middleware'
import { privatePage } from '../../../site/private-page-routes'
import { langOf } from '../../../site/lang'
import {
  reportFormBody,
  externalReportReceivedBody,
  reportSignInBody,
  reportTitle,
} from '../../../reports/pages'
import { parseReport } from '../../../reports/report'
import { readPublicExternalTalk } from '../../../communities/public-external-talk-store'
import { saveExternalReport } from '../../../reports/external-store'

export const constraints = { id: '[1-9][0-9]*' }

export default defineHandler({ param: z.object({ id: z.string() }) })(
  csrf(),
  async (c, { param }) => {
    const id = Number(param.id)
    if (!Number.isSafeInteger(id)) return c.notFound()
    const lang = langOf(c)
    const title = reportTitle(lang)
    const owner = await currentOwner(c)
    if (!owner)
      return privatePage(
        c,
        title,
        reportSignInBody(
          routeOf('GET /reports/external/:id', { params: { id: param.id } }),
          lang,
        ),
        401,
        'narrow',
      )
    const talk = await readPublicExternalTalk(c.env.DB, id)
    if (!talk) return c.notFound()
    if (c.req.method === 'GET' && c.req.query('result') === 'received')
      return privatePage(
        c,
        title,
        externalReportReceivedBody(talk, lang),
        200,
        'narrow',
      )
    const form =
      c.req.method === 'POST' ? await c.req.parseBody({ all: true }) : null
    const report = form && parseReport(form)
    if (report?.kind === 'valid') {
      const saved = await saveExternalReport(
        c.env.DB,
        talk,
        owner.userId,
        report,
        Math.floor(Date.now() / 1000),
      )
      return saved
        ? c.redirect(
            routeOf('GET /reports/external/:id', {
              params: { id: param.id },
              query: { result: 'received' },
            }),
            303,
          )
        : c.notFound()
    }
    return privatePage(
      c,
      title,
      reportFormBody(
        {
          talkId: id,
          title: talk.title,
          url: talk.url,
          reason: typeof form?.reason === 'string' ? form.reason : '',
          note: typeof form?.note === 'string' ? form.note : '',
          error: report?.kind ?? null,
        },
        lang,
      ),
      report ? 400 : 200,
      'narrow',
    )
  },
)
