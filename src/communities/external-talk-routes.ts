import { Hono, type Context } from 'hono'
import { csrf } from 'hono/csrf'
import { renderPage } from '../decks/pages'
import { gatheringReturnPath } from '../links/link-address'
import { readLinkPage } from '../links/link-page-resolution-store'
import { readPublicExternalTalk } from './public-external-talk-store'
import { parseSharePath, profilePath } from '../share/path'
import { langOf } from '../site/lang'
import { adminRequest, communityIdOf } from './edit-routes'
import { speakerDeckEmbed } from './external-player'
import { valueOf } from './new-form'
import {
  externalAddBody,
  externalAddPath,
  externalAddTitle,
  externalEditBody,
  externalEditTitle,
  externalRemoveBody,
  externalRemoveTitle,
} from './external-talk-page'
import {
  parseExternalTalkEdit,
  type ExternalTalkEdit,
} from './external-talk-input'
import {
  addExternalTalk,
  type ManagedTalk,
  removeExternalTalk,
  updateExternalTalk,
} from './external-talk-store'

type ExternalEnv = {
  Bindings: Env
  Variables: {
    admin: NonNullable<Awaited<ReturnType<typeof adminRequest>>>
    target: ManagedTalk
    talk: NonNullable<Awaited<ReturnType<typeof readPublicExternalTalk>>>
  }
}
export const externalTalkRoutes = new Hono<ExternalEnv>()
const path = '/communities/:id/external-talks/new'

externalTalkRoutes.use('/communities/:id/external-talks/*', async (c, next) => {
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
    embedCode: '',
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
      gatheringReturnPath(c.req.query('returnTo')),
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
    presenterPostUrl: valueOf(body, 'presenterPostUrl'),
  }
  const fromGathered = valueOf(body, 'fromGathered')
  const embedCode = valueOf(body, 'embedCode')
  const player = speakerDeckEmbed(fields.url, embedCode)
  const result = player.ok
    ? await addExternalTalk(c.env.DB, {
        ...fields,
        fromGathered,
        communityId: community.id,
        playerUrl: player.url,
        addedBy: owner.userId,
        now: Math.floor(Date.now() / 1000),
      })
    : { kind: player.reason }
  const lang = langOf(c)
  if (result.kind === 'forbidden') return c.notFound()
  const returnTo = gatheringReturnPath(c.req.query('returnTo'))
  if (result.kind === 'added')
    return c.redirect(
      returnTo ??
        externalAddPath(community.id) +
          '?added=1&meetingUrl=' +
          encodeURIComponent(fields.meetingUrl) +
          (fromGathered === fields.meetingUrl ? '&from=gathered' : ''),
      303,
    )
  return renderPage(
    c,
    externalAddTitle(lang),
    externalAddBody(
      community.id,
      { ...fields, embedCode },
      result.kind,
      lang,
      fromGathered,
      returnTo,
    ),
    result.kind === 'duplicate' || result.kind === 'full' ? 409 : 400,
    undefined,
    'narrow',
  )
})

const rowPath = '/communities/:id/external-talks/:talk'
externalTalkRoutes.use(`${rowPath}/*`, async (c, next) => {
  const talkId = communityIdOf(c.req.param('talk'))
  if (talkId === null) return c.notFound()
  const { community, owner } = c.get('admin')
  const target = { communityId: community.id, userId: owner.userId, talkId }
  const talk = await readPublicExternalTalk(c.env.DB, talkId)
  if (!talk || talk.communityId !== community.id) return c.notFound()
  c.set('target', target)
  c.set('talk', talk)
  return next()
})

function rowBack(c: Context<ExternalEnv>) {
  const path = c.req.query('returnTo')
  if (path && parseSharePath(path).kind === 'profile') return path
  return (
    gatheringReturnPath(path) ?? profilePath(c.get('admin').community.handle)
  )
}

function editForm(
  c: Context<ExternalEnv>,
  fields: ExternalTalkEdit & { embedCode: string; originalUrl: string },
  problem: keyof ExternalTalkEdit | 'embedCode' | 'duplicate' | 'stale' | null,
) {
  const { communityId, talkId } = c.get('target')
  const lang = langOf(c)
  return renderPage(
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
    undefined,
    'narrow',
  )
}

function storedEditForm(
  c: Context<ExternalEnv>,
  talk: ExternalEnv['Variables']['talk'],
  problem: 'stale' | null,
) {
  return editForm(c, { ...talk, originalUrl: talk.url, embedCode: '' }, problem)
}

externalTalkRoutes.get(`${rowPath}/edit`, (c) =>
  storedEditForm(c, c.get('talk'), null),
)

externalTalkRoutes.post(`${rowPath}/edit`, csrf(), async (c) => {
  const body = await c.req.parseBody()
  const talk = c.get('talk')
  const embedCode = valueOf(body, 'embedCode')
  // Older forms did not identify the slide their pasted player belonged to.
  const unboundPlayer =
    body.originalUrl === undefined &&
    body.url === undefined &&
    embedCode.trim() !== ''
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
    embedCode,
  }
  const parsed = parseExternalTalkEdit(fields)
  if (!parsed.ok) return editForm(c, fields, parsed.reason)
  const player = speakerDeckEmbed(parsed.value.url, fields.embedCode)
  if (!player.ok) return editForm(c, fields, player.reason)
  const result = await updateExternalTalk(
    c.env.DB,
    { ...c.get('target'), pageUrl: talk.pageUrl, url: talk.url },
    parsed.value,
    player.url,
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

externalTalkRoutes.get(`${rowPath}/remove`, (c) => {
  const { communityId, talkId } = c.get('target')
  const lang = langOf(c)
  return renderPage(
    c,
    externalRemoveTitle(lang),
    externalRemoveBody(
      communityId,
      talkId,
      c.get('talk').title,
      rowBack(c),
      lang,
    ),
    200,
    undefined,
    'narrow',
  )
})

externalTalkRoutes.post(`${rowPath}/remove`, csrf(), async (c) => {
  if (!(await removeExternalTalk(c.env.DB, c.get('target'))))
    return c.notFound()
  const back = rowBack(c)
  if (back.startsWith('/link/')) {
    const page = await readLinkPage(
      c.env.DB,
      back.slice('/link/'.length),
      async () => c.get('admin').owner.userId,
    )
    if (page.kind !== 'shown')
      return c.redirect(profilePath(c.get('admin').community.handle), 303)
  }
  return c.redirect(back, 303)
})
