import { routeOf } from '@/zero/shared'
import { externalAddBody } from '../../../../../communities/external-talk-form-page'
import type { Context } from 'hono'
import { csrf } from 'hono/csrf'
import { privatePage } from '../../../../../site/private-page-routes'
import { readSharedDeployment } from '../../../../../share/store'
import { localDeckPath } from '../../../../../communities/linked-deck-url'
import { sharePath } from '../../../../../share/path'
import { langOf } from '../../../../../site/lang'
import { valueOf } from '../../../../../communities/new-form'
import { externalAddTitle } from '../../../../../communities/external-talk-page'
import type { ExternalTalkFields } from '../../../../../communities/external-talk-input'
import { addExternalTalk } from '../../../../../communities/external-talk-store'
import {
  defineHandler,
  ExternalEnv,
  addReturnPath,
} from '../../../../../communities/external-talk-shared-routes'

async function resolveAddFields(
  c: Context<ExternalEnv>,
  fields: ExternalTalkFields,
) {
  const local = localDeckPath(fields.url, c.env.PUBLIC_ORIGIN)
  if (!local) return { fields, preview: '' }
  if (local.kind !== 'deck' && local.kind !== 'page') return null
  const shared = await readSharedDeployment(c.env.DB, local.handle, local.slug)
  if (!shared) return null
  return {
    preview: (shared.title ?? local.slug) + ' · @' + local.handle,
    fields: {
      ...fields,
      linkedDeckId: shared.deckId,
      url: new URL(
        sharePath(local.handle, local.slug),
        c.env.PUBLIC_ORIGIN ?? c.req.url,
      ).href,
      title: (shared.title || local.slug).slice(0, 100),
      presenter: '',
      presenterPostUrl: '',
    },
  }
}

export default defineHandler(csrf(), async (c) => {
  const { community, owner } = c.get('editor')
  const body = await c.req.parseBody()
  const fields = {
    meetingUrl: valueOf(body, 'meetingUrl'),
    url: valueOf(body, 'url'),
    title: valueOf(body, 'title'),
    presenter: valueOf(body, 'presenter'),
    presenterPostUrl: valueOf(body, 'presenterPostUrl'),
  }
  const fromGathered = valueOf(body, 'fromGathered')
  const input = await resolveAddFields(c, fields)
  const result =
    input === null
      ? { kind: 'unavailable' as const }
      : await addExternalTalk(c.env.DB, {
          ...input.fields,
          fromGathered,
          communityId: community.id,
          playerUrl: null,
          addedBy: owner.userId,
          now: Math.floor(Date.now() / 1000),
        })
  const lang = langOf(c)
  if (result.kind === 'forbidden') return c.notFound()
  const returnTo = addReturnPath(c)
  if (result.kind === 'added')
    return c.redirect(
      returnTo ??
        routeOf('GET /communities/:id/external-talks/new', {
          params: { id: String(community.id) },
          query: {
            added: '1',
            meetingUrl: fields.meetingUrl,
            ...(fromGathered === fields.meetingUrl ? { from: 'gathered' } : {}),
          },
        }),
      303,
    )
  return privatePage(
    c,
    externalAddTitle(lang),
    externalAddBody(
      community.id,
      fields,
      result.kind,
      lang,
      fromGathered,
      returnTo,
      result.kind === 'unavailable' ? '' : (input?.preview ?? ''),
    ),
    result.kind === 'duplicate' || result.kind === 'full' ? 409 : 400,
    'narrow',
  )
})
