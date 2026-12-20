import { z } from 'zod'
import { privateAccessPage } from '../site/private-page-routes'
import type { Context } from 'hono'
import { currentOwner } from '../auth/owner-middleware'
import type { Owner } from '../auth/owner-session'
import { servicePage } from '../site/service-page'
import { PAGE_POLICY } from '../decks/pages'
import { profilePath } from '../share/path'
import { langOf } from '../site/lang'
import type { Community } from './community'
import { editFormOf, type EditCommunityForm } from './edit-form'
import {
  EDIT_NOTICES,
  editPageBody,
  editPageTitle,
  type EditNotice,
} from './edit-page'
import { adminNoticeOf, type AdminNotice } from './admin-notice'
import { listCommunityModerators } from './moderator-store'
import { noticeSchema } from './moderator-text'
import { listCommunityAdmins } from './admin-store'
import { findCommunity, isCommunityAdmin } from './page-store'

export type AppEnv = { Bindings: Env }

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

export const notFound = <E extends AppEnv>(c: Context<E>) =>
  privateAccessPage(c, 'not-found')

export const noticeOf = (value: string | undefined): EditNotice | AdminNotice =>
  EDIT_NOTICES.find((notice) => notice === value) ?? adminNoticeOf(value)

export const editPage = async <E extends AppEnv>(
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

export const backToEdit = (
  community: Community,
  notice: EditNotice | AdminNotice,
) => `${profilePath(community.handle)}/edit${notice ? `?notice=${notice}` : ''}`

export const communityPathSchema = z.object({ id: z.string() })

export const imagePathSchema = communityPathSchema.extend({ image: z.string() })
