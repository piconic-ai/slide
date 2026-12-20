import { csrf } from 'hono/csrf'
import { readPublicExternalTalk } from '../../../../../communities/public-external-talk-store'
import { valueOf } from '../../../../../communities/new-form'
import { parseExternalTalkEdit } from '../../../../../communities/external-talk-input'
import { updateExternalTalk } from '../../../../../communities/external-talk-store'
import {
  defineHandler,
  ExternalEnv,
  rowGuard,
  storedEditForm,
  editForm,
  rowBack,
} from '../../../../../communities/external-talk-shared-routes'

export default defineHandler(csrf(), rowGuard, async (c) => {
  const body = await c.req.parseBody()
  const talk = c.get('talk')
  // Older forms did not identify the slide their pasted player belonged to.
  const unboundPlayer =
    body.originalUrl === undefined &&
    body.url === undefined &&
    valueOf(body, 'embedCode').trim() !== ''
  if (
    unboundPlayer ||
    (body.originalUrl !== undefined && body.originalUrl !== talk.url)
  )
    return storedEditForm(c, talk, 'stale')
  const fields = {
    originalUrl: talk.url,
    url: body.url === undefined ? talk.url : valueOf(body, 'url'),
    title: valueOf(body, 'title'),
    presenter: valueOf(body, 'presenter'),
    presenterPostUrl:
      typeof body.presenterPostUrl === 'string'
        ? body.presenterPostUrl
        : undefined,
  }
  const parsed = parseExternalTalkEdit(fields)
  if (!parsed.ok) return editForm(c, fields, parsed.reason)
  const result = await updateExternalTalk(
    c.env.DB,
    { ...c.get('target'), pageUrl: talk.pageUrl, url: talk.url },
    parsed.value,
    null,
  )
  if (result === 'notFound') return c.notFound()
  if (result === 'stale') {
    const current = await readPublicExternalTalk(c.env.DB, talk.id)
    if (!current || current.communityId !== talk.communityId)
      return c.notFound()
    return storedEditForm(c, current, result)
  }
  if (result === 'duplicate') return editForm(c, fields, result)
  return c.redirect(rowBack(c), 303)
})
