import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { renderPage } from '../decks/pages'
import { langOf } from '../site/lang'
import { adminRequest, communityIdOf } from './edit-routes'
import { valueOf } from './new-form'
import {
  externalAddBody,
  externalAddPath,
  externalAddTitle,
} from './external-talk-page'
import { addExternalTalk } from './external-talk-store'

export const externalTalkRoutes = new Hono<{
  Bindings: Env
  Variables: { admin: NonNullable<Awaited<ReturnType<typeof adminRequest>>> }
}>()
const path = '/communities/:id/external-talks/new'

externalTalkRoutes.use(path, async (c, next) => {
  const id = communityIdOf(c.req.param('id'))
  const admin = await adminRequest(c, id)
  if (!admin) return c.notFound()
  c.set('admin', admin)
  return next()
})

externalTalkRoutes.get(path, (c) => {
  const fields = {
    meetingUrl: c.req.query('meetingUrl') ?? '',
    url: '',
    title: '',
    presenter: '',
  }
  const lang = langOf(c)
  return renderPage(
    c,
    externalAddTitle(lang),
    externalAddBody(
      c.get('admin').community.id,
      fields,
      c.req.query('added') === '1' ? 'saved' : null,
      lang,
      c.req.query('from') === 'gathered' ? fields.meetingUrl : '',
    ),
    200,
    undefined,
    'narrow',
  )
})

externalTalkRoutes.post(path, csrf(), async (c) => {
  const { community, owner } = c.get('admin')
  const body = await c.req.parseBody()
  const fields = {
    meetingUrl: valueOf(body, 'meetingUrl'),
    url: valueOf(body, 'url'),
    title: valueOf(body, 'title'),
    presenter: valueOf(body, 'presenter'),
  }
  const fromGathered = valueOf(body, 'fromGathered')
  const result = await addExternalTalk(c.env.DB, {
    ...fields,
    fromGathered,
    communityId: community.id,
    playerUrl: null,
    addedBy: owner.userId,
    now: Math.floor(Date.now() / 1000),
  })
  const lang = langOf(c)
  if (result.kind === 'forbidden') return c.notFound()
  if (result.kind === 'added')
    return c.redirect(
      externalAddPath(community.id) +
        '?added=1&meetingUrl=' +
        encodeURIComponent(fields.meetingUrl) +
        (fromGathered === fields.meetingUrl ? '&from=gathered' : ''),
      303,
    )
  return renderPage(
    c,
    externalAddTitle(lang),
    externalAddBody(community.id, fields, result.kind, lang, fromGathered),
    result.kind === 'duplicate' || result.kind === 'full' ? 409 : 400,
    undefined,
    'narrow',
  )
})
