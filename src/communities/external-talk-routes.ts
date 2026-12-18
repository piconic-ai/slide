import { handleSchema } from '../share/handle'
import { createFactory } from 'hono/factory'
import { z } from 'zod'
import {
  externalAddBody,
  externalEditBody,
  externalRemoveBody,
} from './external-talk-form-page'
import { Hono, type Context } from 'hono'
import { csrf } from 'hono/csrf'
import { privatePage } from '../site/private-page-routes'
import { gatheringReturnPath } from '../links/link-address'
import { readLinkPage } from '../links/link-page-resolution-store'
import { readPublicExternalTalk } from './public-external-talk-store'
import { readSharedDeployment } from '../share/store'
import { localDeckPath } from './linked-deck-url'
import { parseSharePath, profilePath, sharePath } from '../share/path'
import { langOf } from '../site/lang'
import { currentOwner } from '../auth/owner-middleware'
import type { Owner } from '../auth/owner-session'
import type { Community } from './community'
import { communityIdOf } from './edit-routes'
import { findCommunity } from './page-store'
import { communityRole } from './role-store'
import { valueOf } from './new-form'
import {
  externalAddPath,
  externalAddTitle,
  externalEditTitle,
  externalRemoveTitle,
} from './external-talk-page'
import {
  parseExternalTalkEdit,
  type ExternalTalkEdit,
  type ExternalTalkFields,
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
    editor: { owner: Owner; community: Community }
    target: ManagedTalk
    talk: NonNullable<Awaited<ReturnType<typeof readPublicExternalTalk>>>
  }
}
// The middleware sets editor, target and talk for the handlers.
const { defineHandler } = createFactory<ExternalEnv>()

export const externalTalkRoutes = new Hono<ExternalEnv>()
const path = '/communities/:id/external-talks/new'

externalTalkRoutes.use('/communities/:id/external-talks/*', async (c, next) => {
  const id = communityIdOf(c.req.param('id'))
  if (id === null) return c.notFound()
  const owner = await currentOwner(c)
  if (!owner || !(await communityRole(c.env.DB, id, owner.userId)))
    return c.notFound()
  const community = await findCommunity(c.env.DB, id)
  if (!community) return c.notFound()
  c.set('editor', { owner, community })
  return next()
})

function addReturnPath(c: Context<ExternalEnv>) {
  const path = c.req.query('returnTo')
  const community = profilePath(c.get('editor').community.handle)
  return path === community ? community : gatheringReturnPath(path)
}

externalTalkRoutes.get(
  path,
  defineHandler((c) => {
    const fields = {
      meetingUrl: c.req.query('meetingUrl') ?? '',
      url: '',
      title: '',
      presenter: '',
    }
    const lang = langOf(c)
    return privatePage(
      c,
      externalAddTitle(lang),
      externalAddBody(
        c.get('editor').community.id,
        fields,
        c.req.query('added') === '1' ? 'saved' : null,
        lang,
        c.req.query('from') === 'gathered' ? fields.meetingUrl : '',
        addReturnPath(c),
      ),
      200,
      'narrow',
    )
  }),
)

externalTalkRoutes.get(
  path + '/preview',
  defineHandler({
    response: z.strictObject({ title: z.string(), author: handleSchema }),
  })(async (c) => {
    const local = localDeckPath(c.req.query('url') ?? '', c.env.PUBLIC_ORIGIN)
    if (local?.kind !== 'deck' && local?.kind !== 'page') return c.notFound()
    const deck = await readSharedDeployment(c.env.DB, local.handle, local.slug)
    if (!deck) return c.notFound()
    c.header('Cache-Control', 'no-store')
    return { title: deck.title ?? local.slug, author: local.handle }
  }),
)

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

externalTalkRoutes.post(
  path,
  defineHandler(csrf(), async (c) => {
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
          externalAddPath(community.id) +
            '?added=1&meetingUrl=' +
            encodeURIComponent(fields.meetingUrl) +
            (fromGathered === fields.meetingUrl ? '&from=gathered' : ''),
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
  }),
)

const rowPath = '/communities/:id/external-talks/:talk'
externalTalkRoutes.use(`${rowPath}/*`, async (c, next) => {
  const talkId = communityIdOf(c.req.param('talk'))
  if (talkId === null) return c.notFound()
  const { community, owner } = c.get('editor')
  const target = { communityId: community.id, userId: owner.userId, talkId }
  const talk = await readPublicExternalTalk(c.env.DB, talkId, true)
  if (!talk || talk.communityId !== community.id) return c.notFound()
  if (talk.linkedDeckId && c.req.path.endsWith('/edit')) return c.notFound()
  c.set('target', target)
  c.set('talk', talk)
  return next()
})

function rowBack(c: Context<ExternalEnv>) {
  const path = c.req.query('returnTo')
  if (path && parseSharePath(path).kind === 'profile') return path
  return (
    gatheringReturnPath(path) ?? profilePath(c.get('editor').community.handle)
  )
}

function editForm(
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

function storedEditForm(
  c: Context<ExternalEnv>,
  talk: ExternalEnv['Variables']['talk'],
  problem: 'stale' | null,
) {
  return editForm(c, { ...talk, originalUrl: talk.url }, problem)
}

externalTalkRoutes.get(
  `${rowPath}/edit`,
  defineHandler((c) => storedEditForm(c, c.get('talk'), null)),
)

externalTalkRoutes.post(
  `${rowPath}/edit`,
  defineHandler(csrf(), async (c) => {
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
  }),
)

externalTalkRoutes.get(
  `${rowPath}/remove`,
  defineHandler((c) => {
    const { communityId, talkId } = c.get('target')
    const lang = langOf(c)
    return privatePage(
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
      'narrow',
    )
  }),
)

externalTalkRoutes.post(
  `${rowPath}/remove`,
  defineHandler(csrf(), async (c) => {
    if (!(await removeExternalTalk(c.env.DB, c.get('target'))))
      return c.notFound()
    const back = rowBack(c)
    if (back.startsWith('/link/')) {
      const page = await readLinkPage(
        c.env.DB,
        back.slice('/link/'.length),
        async () => c.get('editor').owner.userId,
      )
      if (page.kind !== 'shown')
        return c.redirect(profilePath(c.get('editor').community.handle), 303)
    }
    return c.redirect(back, 303)
  }),
)
