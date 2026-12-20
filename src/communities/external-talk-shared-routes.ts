import { createFactory } from 'hono/factory'
import { externalEditBody } from './external-talk-form-page'
import type { Context } from 'hono'
import { privatePage } from '../site/private-page-routes'
import { gatheringReturnPath } from '../links/link-address'
import { readPublicExternalTalk } from './public-external-talk-store'
import { parseSharePath, profilePath } from '../share/path'
import { langOf } from '../site/lang'
import type { Owner } from '../auth/owner-session'
import type { Community } from './community'
import { externalEditTitle } from './external-talk-page'
import type { ExternalTalkEdit } from './external-talk-input'
import type { ManagedTalk } from './external-talk-store'

export type ExternalEnv = {
  Bindings: Env
  Variables: {
    editor: { owner: Owner; community: Community }
    target: ManagedTalk
    talk: NonNullable<Awaited<ReturnType<typeof readPublicExternalTalk>>>
  }
}

// The middleware sets editor, target and talk for the handlers.
export const { defineHandler } = createFactory<ExternalEnv>()

export const path = '/communities/:id/external-talks/new'

export function addReturnPath(c: Context<ExternalEnv>) {
  const path = c.req.query('returnTo')
  const community = profilePath(c.get('editor').community.handle)
  return path === community ? community : gatheringReturnPath(path)
}

export function rowBack(c: Context<ExternalEnv>) {
  const path = c.req.query('returnTo')
  if (path && parseSharePath(path).kind === 'profile') return path
  return (
    gatheringReturnPath(path) ?? profilePath(c.get('editor').community.handle)
  )
}

export function editForm(
  c: Context<ExternalEnv>,
  fields: ExternalTalkEdit & { originalUrl: string },
  problem: keyof ExternalTalkEdit | 'duplicate' | 'stale' | null,
) {
  const { communityId, talkId } = c.get('target')
  const lang = langOf(c)
  return privatePage(
    c,
    externalEditTitle(lang),
    externalEditBody(
      communityId,
      talkId,
      {
        ...fields,
        presenterPostUrl:
          fields.presenterPostUrl === undefined
            ? c.get('talk').presenterPostUrl
            : fields.presenterPostUrl,
      },
      problem,
      lang,
      rowBack(c),
    ),
    problem === 'duplicate' || problem === 'stale' ? 409 : problem ? 400 : 200,
    'narrow',
  )
}

export function storedEditForm(
  c: Context<ExternalEnv>,
  talk: ExternalEnv['Variables']['talk'],
  problem: 'stale' | null,
) {
  return editForm(c, { ...talk, originalUrl: talk.url }, problem)
}
