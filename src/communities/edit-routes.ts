import { z } from 'zod'
import { defineHandler } from '../app/handler-routes'
import { privateAccessPage } from '../site/private-page-routes'
import { Hono, type Context } from 'hono'
import { csrf } from 'hono/csrf'
import { checkHandle } from '../auth/handle-rules'
import { currentOwner } from '../auth/owner-middleware'
import type { Owner } from '../auth/owner-session'
import { servicePage } from '../site/service-page'
import { PAGE_POLICY } from '../decks/pages'
import { FACE_ASKED_AGAIN, FACE_KEPT } from '../profile/face'
import { cleanPng } from '../profile/picture-png'
import { profilePath } from '../share/path'
import { langOf } from '../site/lang'
import type { Community } from './community'
import { editFormOf, readEditForm, type EditCommunityForm } from './edit-form'
import {
  EDIT_NOTICES,
  editPageBody,
  editPageTitle,
  type EditNotice,
} from './edit-page'
import { adminNoticeOf, type AdminNotice } from './admin-notice'
import { listCommunityModerators } from './moderator-store'
import { noticeSchema } from './moderator-text'
import {
  addCommunityAdmin,
  deleteCommunity,
  listCommunityAdmins,
  removeCommunityAdmin,
} from './admin-store'
import {
  IMAGE_RULES,
  isCommunityImage,
  type CommunityImage,
} from './image-policy'
import {
  readCommunityImage,
  removeCommunityImage,
  saveCommunityImage,
} from './image-store'
import { markTaken, type FormBody } from './new-form'
import { findCommunity, isCommunityAdmin } from './page-store'
import { replaceCommunityLinks, updateCommunity } from './store'
import { readNewCalendarsSoon, waitUntilOf } from '../feeds/reader-routes'

type AppEnv = { Bindings: Env }

/** The forms of a community's editing page, and its pictures. */
export const communityEditForms = new Hono<AppEnv>()

/** A community's number as a path spells it. */
export const communityIdOf = (text: string | undefined) =>
  text !== undefined &&
  /^[1-9][0-9]{0,15}$/u.test(text) &&
  Number.isSafeInteger(Number(text))
    ? Number(text)
    : null

/**
 * The community a request may change, and who asks: only a signed-in admin
 * of it (F30-AC70). Anyone else, and a community that is not there, get
 * null alike, so nobody learns who runs what.
 */
export async function adminRequest<E extends AppEnv>(
  c: Context<E>,
  communityId: number | null,
): Promise<Readonly<{ owner: Owner; community: Community }> | null> {
  if (communityId === null) return null
  const owner = await currentOwner(c)
  if (!owner) return null
  if (!(await isCommunityAdmin(c.env.DB, communityId, owner.userId)))
    return null
  const community = await findCommunity(c.env.DB, communityId)
  return community ? { owner, community } : null
}

const notFound = <E extends AppEnv>(c: Context<E>) =>
  privateAccessPage(c, 'not-found')

const noticeOf = (value: string | undefined): EditNotice | AdminNotice =>
  EDIT_NOTICES.find((notice) => notice === value) ?? adminNoticeOf(value)

const editPage = async <E extends AppEnv>(
  c: Context<E>,
  input: Readonly<{
    community: Community
    viewer: string
    form: EditCommunityForm
    notice: EditNotice | AdminNotice
  }>,
  status: 200 | 400 | 409 = 200,
) => {
  const lang = langOf(c)
  const [admins, moderators] = await Promise.all([
    listCommunityAdmins(c.env.DB, input.community.id),
    listCommunityModerators(c.env.DB, input.community.id),
  ])
  c.header('Cache-Control', 'private, no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header(
    'Content-Security-Policy',
    PAGE_POLICY.replace("style-src 'unsafe-inline'", "style-src 'self'"),
  )
  return c.html(
    await servicePage(
      c,
      editPageTitle(lang),
      editPageBody(
        {
          ...input,
          admins,
          moderators,
          moderatorNotice: noticeSchema.safeParse(c.req.query('notice')).data,
        },
        lang,
      ),
      'narrow',
    ),
    status,
  )
}

/**
 * `/@handle/edit`: the editing page, for the community's admins alone. The
 * page answers anyone else as missing.
 */
export async function showCommunityEdit<E extends AppEnv>(
  c: Context<E>,
  communityId: number,
  unavailable: () => Response | Promise<Response>,
): Promise<Response> {
  const asked = await adminRequest(c, communityId)
  if (!asked) return unavailable()
  return editPage(c, {
    community: asked.community,
    viewer: asked.owner.userId,
    form: editFormOf(asked.community),
    notice: noticeOf(c.req.query('notice')),
  })
}

const backToEdit = (community: Community, notice: EditNotice | AdminNotice) =>
  `${profilePath(community.handle)}/edit${notice ? `?notice=${notice}` : ''}`

const communityPathSchema = z.object({ id: z.string() })
const imagePathSchema = communityPathSchema.extend({ image: z.string() })
const adminPathSchema = communityPathSchema.extend({ user: z.string() })

/**
 * Saves what an admin changed (F30-AC69, F30-AC45): the name, the
 * description, the color, the other links and the links. A link another community holds is not taken,
 * and nothing is saved.
 */
communityEditForms.post(
  '/communities/:id/edit',
  defineHandler({ param: communityPathSchema })(
    csrf(),
    async (c, { param }) => {
      const asked = await adminRequest(c, communityIdOf(param.id))
      if (!asked) return notFound(c)
      const { community } = asked
      const viewer = asked.owner.userId
      const read = readEditForm(
        (await c.req.parseBody({ all: true })) as FormBody,
      )
      if (read.kind === 'edited')
        return editPage(c, { community, viewer, form: read.form, notice: null })
      if (read.kind === 'refused')
        return editPage(
          c,
          { community, viewer, form: read.form, notice: null },
          400,
        )
      const at = Math.floor(Date.now() / 1000)
      const links = await replaceCommunityLinks(c.env.DB, {
        communityId: community.id,
        links: read.links,
        now: at,
      })
      if (links.kind === 'links')
        return editPage(
          c,
          {
            community,
            viewer,
            form: {
              ...read.form,
              links: markTaken(read.form.links, links.conflicts),
            },
            notice: null,
          },
          409,
        )
      await updateCommunity(c.env.DB, {
        communityId: community.id,
        name: read.name,
        description: read.description,
        color: read.color,
        sites: read.sites,
      })
      await readNewCalendarsSoon(c.env, waitUntilOf(c), community.id, at)
      return c.redirect(backToEdit(community, 'saved'), 303)
    },
  ),
)

/** Room for the form around a picture's bytes. */
const FORM_OVERHEAD_BYTES = 64 * 1024

/**
 * Puts up a logo or a cover (F30-AC29, F30-AC30). The page shrinks the
 * chosen picture in the browser and sends a PNG of the shape the picture
 * takes; the service keeps that PNG, stripped of what it is not shown
 * with, and refuses anything else, however it was named or sent.
 */
communityEditForms.post(
  '/communities/:id/:image{(?:logo|cover)}',
  defineHandler({ param: imagePathSchema })(csrf(), async (c, { param }) => {
    const image = param.image
    const asked = await adminRequest(c, communityIdOf(param.id))
    if (!asked || !isCommunityImage(image)) return notFound(c)
    const { community } = asked
    const rule = IMAGE_RULES[image].png
    const refuse = () =>
      editPage(
        c,
        {
          community,
          viewer: asked.owner.userId,
          form: editFormOf(community),
          notice: 'image-refused',
        },
        400,
      )
    const declared = Number(c.req.header('Content-Length') ?? 0)
    if (declared > rule.maxBytes + FORM_OVERHEAD_BYTES) return refuse()
    const file = (await c.req.parseBody()).image
    if (!(file instanceof File) || file.size === 0 || file.size > rule.maxBytes)
      return refuse()
    const png = cleanPng(new Uint8Array(await file.arrayBuffer()), rule)
    if (png.kind === 'refused') return refuse()
    await saveCommunityImage(
      { database: c.env.DB, bucket: c.env.UPLOADS },
      // In milliseconds: the time is the picture's version in its address.
      { communityId: community.id, image, bytes: png.bytes, now: Date.now() },
    )
    return c.redirect(backToEdit(community, image), 303)
  }),
)

/** Back to the initial, or to the default pattern (F30-AC31). */
communityEditForms.post(
  '/communities/:id/:image{(?:logo|cover)}/remove',
  defineHandler({ param: imagePathSchema })(csrf(), async (c, { param }) => {
    const image = param.image
    const asked = await adminRequest(c, communityIdOf(param.id))
    if (!asked || !isCommunityImage(image)) return notFound(c)
    await removeCommunityImage(
      { database: c.env.DB, bucket: c.env.UPLOADS },
      { communityId: asked.community.id, image },
    )
    return c.redirect(
      backToEdit(asked.community, `${image}-removed` as const),
      303,
    )
  }),
)

/** What every picture answer says: an image and nothing else. */
const IMAGE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
} as const

/**
 * A community's logo or cover, as it was put up. Asked for under its own
 * version, it may be kept long; otherwise it is asked for again.
 */
communityEditForms.get(
  '/communities/:id/:image{(?:logo|cover)}',
  defineHandler({ param: imagePathSchema })(async (c, { param }) => {
    const communityId = communityIdOf(param.id)
    const image = param.image as CommunityImage
    const community =
      communityId === null ? null : await findCommunity(c.env.DB, communityId)
    const at = community
      ? image === 'logo'
        ? community.logoAt
        : community.coverAt
      : null
    const stored =
      community && at !== null
        ? await readCommunityImage(c.env.UPLOADS, community.id, image)
        : null
    if (!stored)
      return new Response(null, {
        status: 404,
        headers: { ...IMAGE_HEADERS, 'Cache-Control': FACE_ASKED_AGAIN },
      })
    return new Response(stored.body, {
      headers: {
        ...IMAGE_HEADERS,
        'Content-Type': 'image/png',
        'Cache-Control':
          c.req.query('v') === String(at) ? FACE_KEPT : FACE_ASKED_AGAIN,
      },
    })
  }),
)

/** Makes the person a handle names an admin too (F30-AC27). */
communityEditForms.post(
  '/communities/:id/admins',
  defineHandler({ param: communityPathSchema })(
    csrf(),
    async (c, { param }) => {
      const asked = await adminRequest(c, communityIdOf(param.id))
      if (!asked) return notFound(c)
      const typed = (await c.req.parseBody()).handle
      const handle = checkHandle(
        typeof typed === 'string'
          ? typed.trim().replace(/^@/u, '').toLowerCase()
          : '',
      )
      const result =
        handle.kind === 'refused'
          ? 'no_person'
          : await addCommunityAdmin(c.env.DB, {
              communityId: asked.community.id,
              handle: handle.handle,
              now: Math.floor(Date.now() / 1000),
            })
      const notice = {
        added: 'admin-added',
        already: 'admin-already',
        no_person: 'admin-unknown',
      } as const
      return c.redirect(backToEdit(asked.community, notice[result]), 303)
    },
  ),
)

/**
 * Takes an admin off (F30-AC27): another admin, or oneself, who then goes
 * to the community's page. The last admin stays, and is told why
 * (F30-AC28).
 */
communityEditForms.post(
  '/communities/:id/admins/:user/remove',
  defineHandler({ param: adminPathSchema })(csrf(), async (c, { param }) => {
    const asked = await adminRequest(c, communityIdOf(param.id))
    if (!asked) return notFound(c)
    const userId = param.user
    const result = await removeCommunityAdmin(c.env.DB, {
      communityId: asked.community.id,
      userId,
    })
    if (result === 'removed' && userId === asked.owner.userId)
      return c.redirect(profilePath(asked.community.handle), 303)
    return c.redirect(
      backToEdit(
        asked.community,
        result === 'last' ? 'admin-last' : 'admin-removed',
      ),
      303,
    )
  }),
)

/**
 * Deletes the community (F30-AC32, F30-AC71) once its handle is typed: the
 * page enables "delete" only then, and the service checks it again.
 */
communityEditForms.post(
  '/communities/:id/delete',
  defineHandler({ param: communityPathSchema })(
    csrf(),
    async (c, { param }) => {
      const asked = await adminRequest(c, communityIdOf(param.id))
      if (!asked) return notFound(c)
      const confirm = (await c.req.parseBody()).confirm
      if (
        typeof confirm !== 'string' ||
        confirm.trim() !== asked.community.handle
      )
        return editPage(
          c,
          {
            community: asked.community,
            viewer: asked.owner.userId,
            form: editFormOf(asked.community),
            notice: 'delete-mismatch',
          },
          400,
        )
      await deleteCommunity(
        { database: c.env.DB, bucket: c.env.UPLOADS },
        { communityId: asked.community.id, now: Math.floor(Date.now() / 1000) },
      )
      return c.redirect('/settings', 303)
    },
  ),
)
