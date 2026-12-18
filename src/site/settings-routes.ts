import { privatePage } from '../site/private-page-routes'
import { Hono, type Context } from 'hono'
import { defineHandler } from '../app/handler-routes'
import { HTTPException } from 'hono/http-exception'
import { csrf } from 'hono/csrf'
import { z } from 'zod'
import {
  readTranslationAllowed,
  setTranslationAllowed,
} from '../translations/author-setting-store'
import { currentOwner } from '../auth/owner-middleware'
import { ownerSession, type Owner } from '../auth/owner-session'
import { listDeviceSessions } from '../auth/sessions-store'
import type { DeviceNotice } from './settings-account-frame'
import { accountTitles, signInPrompt } from '../decks/pages'
import { listConnections } from '../mcp/connections-store'
import { mcpResource } from '../mcp/oauth-metadata'
import { readHandle } from '../share/store'
import {
  checkProfile,
  fieldsOfForm,
  type ProfileFields,
  type ProfileProblem,
} from '../profile/profile-input'
import {
  readEmail,
  readProfile,
  saveProfile,
  type StoredProfile,
} from '../profile/store'
import { facePath, faceSourceOf } from '../profile/face'
import { forgetGravatar } from '../profile/gravatar-store'
import {
  PICTURE_PNG_MAX_BYTES,
  PICTURE_SMALL_PNG_MAX_BYTES,
  type PictureRefusal,
} from '../profile/picture-policy'
import { cleanPicturePng, cleanSmallPicturePng } from '../profile/picture-png'
import {
  hasSmallPicture,
  readPictureTime,
  removePicture,
  savePicture,
} from '../profile/picture-store'
import type { PictureView } from './settings-profile-frame'
import { listMuted } from '../mutes/store'
import { listBlocked } from '../blocks/store'
import { readOptOuts } from '../notifications/store'
import { accountDownloadLinks } from '../exports/links'
import {
  exportPageCount,
  exportPageOf,
  exportSlideRows,
  exportWindow,
} from '../exports/list-view'
import { countSlides, listSlideSummaries } from '../exports/slide-rows-store'
import { langOf } from './lang'
import { settingsBody, settingsTitle } from './settings-pages'

export const settingsRoutes = new Hono<{ Bindings: Env }>()

/** What just happened on the page, as far as its forms are concerned. */
type Outcome = Readonly<{
  /** The profile fields as typed, when a refused form is shown again. */
  fields?: ProfileFields
  problems?: readonly ProfileProblem[]
  saved?: boolean
  picture?: PictureView['result']
  devices?: DeviceNotice
}>

/** The form as it opens: what the author saved, or empty before they did. */
const savedFields = (profile: StoredProfile | null): ProfileFields => ({
  name: profile?.name ?? '',
  bio: profile?.bio ?? '',
  location: profile?.location ?? '',
  website: profile?.website ?? '',
  links: profile?.links ?? [],
  useGravatar: profile?.useGravatar ?? true,
})

/** Draws the settings page. `outcome` says what its forms just did. */
async function settingsPage(
  c: Context<{ Bindings: Env }>,
  owner: Owner,
  outcome: Outcome,
  status: 200 | 400,
) {
  const lang = langOf(c)
  const session = await ownerSession(c)
  const [
    handle,
    email,
    profile,
    pictureTime,
    blocked,
    muted,
    optOuts,
    translationAllowed,
    connections,
    devices,
    slideCount,
  ] = await Promise.all([
    readHandle(c.env.DB, owner.userId),
    readEmail(c.env.DB, owner.userId),
    readProfile(c.env.DB, owner.userId),
    readPictureTime(c.env.DB, owner.userId),
    listBlocked(c.env.DB, owner.userId),
    listMuted(c.env.DB, owner.userId),
    readOptOuts(c.env.DB, owner.userId),
    readTranslationAllowed(c.env.DB, owner.userId),
    listConnections(c.env.DB, owner.userId, Math.floor(Date.now() / 1000)),
    session
      ? listDeviceSessions(
          c.env.DB,
          { userId: owner.userId, sessionId: session.id },
          new Date(),
        )
      : [],
    countSlides(c.env.DB, owner.userId),
  ])
  const exportPage = exportPageOf(c.req.query('export'), slideCount)
  const exportedSlides = await listSlideSummaries(
    c.env.DB,
    owner.userId,
    exportWindow(exportPage),
  )
  return privatePage(
    c,
    settingsTitle(lang),
    settingsBody(
      {
        login: owner.login,
        // Whoever has an owner session has an account, so both exist.
        handle: handle ?? owner.login,
        email: email ?? '',
        devices,
        deviceNotice: outcome.devices ?? 'none',
        profileForm: {
          fields: outcome.fields ?? savedFields(profile),
          problems: outcome.problems ?? [],
          saved: outcome.saved ?? false,
          picture: {
            // The same address as every other place that shows the face.
            src:
              profile?.avatarUrl ??
              facePath(
                owner.userId,
                faceSourceOf({
                  uploadedAt: pictureTime,
                  useGravatar: true,
                  gravatarAt: null,
                }),
              ),
            uploaded: pictureTime !== null,
            result: outcome.picture ?? { kind: 'none' },
          },
        },
        blocked,
        muted,
        optOuts,
        translationAllowed,
        agents: { mcpUrl: mcpResource(c.env.PUBLIC_ORIGIN), connections },
        dataExport: {
          account: accountDownloadLinks(
            {
              picture:
                pictureTime === null
                  ? 'none'
                  : (await hasSmallPicture(c.env.UPLOADS, owner.userId))
                    ? 'pictureAndSmall'
                    : 'picture',
            },
            lang,
          ),
          slides: exportSlideRows(exportedSlides, lang),
          page: exportPage,
          lastPage: exportPageCount(slideCount),
        },
      },
      lang,
      new URL(c.req.url),
    ),
    status,
    'narrow',
  )
}

const signedOutPage = (c: Context<{ Bindings: Env }>) => {
  const lang = langOf(c)
  return privatePage(
    c,
    accountTitles(lang).signInTitle,
    signInPrompt(lang),
    401,
  )
}

settingsRoutes.get(
  '/settings',
  defineHandler(async (c) => {
    const owner = await currentOwner(c)
    if (!owner) return signedOutPage(c)
    const done = c.req.query('saved')
    return settingsPage(
      c,
      owner,
      {
        saved: done === 'profile',
        picture:
          done === 'picture'
            ? { kind: 'changed' }
            : done === 'picture-removed'
              ? { kind: 'removed' }
              : undefined,
        devices: done === 'signed-out-device' ? done : 'none',
      },
      200,
    )
  }),
)

const translationPreferenceSchema = z.object({ allowed: z.enum(['0', '1']) })

settingsRoutes.post(
  '/settings/translation',
  defineHandler({ response: z.strictObject({ allowed: z.boolean() }) })(
    csrf(),
    async (c) => {
      c.header('Cache-Control', 'private, no-store')
      const wantsJson = c.req
        .header('Accept')
        ?.split(',')
        .some((type) => type.trim() === 'application/json')
      const owner = await currentOwner(c)
      if (!owner) {
        if (wantsJson)
          throw new HTTPException(401, {
            res: c.json({ error: 'unauthorized' }, 401),
          })
        return c.redirect('/settings', 303)
      }
      const preference = translationPreferenceSchema.safeParse(
        await c.req.parseBody({ all: true }),
      )
      if (preference.success) {
        const allowed = preference.data.allowed === '1'
        await setTranslationAllowed(
          c.env.DB,
          owner.userId,
          allowed,
          Math.floor(Date.now() / 1000),
        )
        if (wantsJson) return { allowed }
      } else if (wantsJson) {
        throw new HTTPException(400, {
          res: c.json({ error: 'invalid_preference' }, 400),
        })
      }
      return c.redirect('/settings#translation', 303)
    },
  ),
)

settingsRoutes.post(
  '/settings/profile',
  defineHandler(csrf(), async (c) => {
    const owner = await currentOwner(c)
    if (!owner) return signedOutPage(c)
    const body = await c.req.parseBody({ all: true })
    const current = await readProfile(c.env.DB, owner.userId)
    const fields = fieldsOfForm(body, current?.useGravatar ?? true)
    const check = checkProfile(fields)
    if (check.kind === 'invalid')
      return settingsPage(c, owner, { fields, problems: check.problems }, 400)
    await saveProfile(c.env.DB, owner.userId, check.profile)
    // Turned off, the kept Gravatar picture has no use: it goes (saveProfile
    // forgets when it was asked).
    if (current?.useGravatar !== false && !check.profile.useGravatar)
      await forgetGravatar(c.env.UPLOADS, owner.userId)
    return c.redirect('/settings?saved=profile#profile', 303)
  }),
)

/** Room for the form around a picture's bytes. */
const FORM_OVERHEAD_BYTES = 64 * 1024

/**
 * The small copy sent beside the picture: null when none was sent, the
 * cleaned bytes when it is a 96 by 96 PNG, or 'refused' for anything else.
 */
async function smallCopyOf(
  sent: unknown,
): Promise<Uint8Array | null | 'refused'> {
  if (!(sent instanceof File) || sent.size === 0) return null
  if (sent.size > PICTURE_SMALL_PNG_MAX_BYTES) return 'refused'
  const small = cleanSmallPicturePng(new Uint8Array(await sent.arrayBuffer()))
  return small.kind === 'ok' ? small.bytes : 'refused'
}

/**
 * The settings page shrinks a chosen picture in the browser and sends a
 * 256 by 256 PNG, with a 96 by 96 copy for the places that show it small.
 * The service keeps those PNGs, stripped of the chunks they are not shown
 * with, and refuses anything else, however it was sent.
 */
settingsRoutes.post(
  '/settings/picture',
  defineHandler(csrf(), async (c) => {
    const owner = await currentOwner(c)
    if (!owner) return signedOutPage(c)
    const refuse = (reason: PictureRefusal) =>
      settingsPage(c, owner, { picture: { kind: 'refused', reason } }, 400)
    // A body far over the limit is refused before it is read.
    const declared = Number(c.req.header('Content-Length') ?? 0)
    if (
      declared >
      PICTURE_PNG_MAX_BYTES + PICTURE_SMALL_PNG_MAX_BYTES + FORM_OVERHEAD_BYTES
    )
      return refuse('not_shrunk')
    const body = await c.req.parseBody()
    const file = body.picture
    if (!(file instanceof File) || file.size === 0) return refuse('no_file')
    if (file.size > PICTURE_PNG_MAX_BYTES) return refuse('not_shrunk')
    const picture = cleanPicturePng(new Uint8Array(await file.arrayBuffer()))
    if (picture.kind === 'refused') return refuse('not_shrunk')
    const small = await smallCopyOf(body.picture_small)
    if (small === 'refused') return refuse('not_shrunk')
    await savePicture(
      { database: c.env.DB, bucket: c.env.UPLOADS },
      {
        userId: owner.userId,
        bytes: picture.bytes,
        small,
        contentType: 'image/png',
        // In milliseconds: the time is the picture's version in its address.
        now: Date.now(),
      },
    )
    return c.redirect('/settings?saved=picture#profile', 303)
  }),
)

settingsRoutes.post(
  '/settings/picture/remove',
  defineHandler(csrf(), async (c) => {
    const owner = await currentOwner(c)
    if (!owner) return signedOutPage(c)
    await removePicture(
      { database: c.env.DB, bucket: c.env.UPLOADS },
      owner.userId,
    )
    return c.redirect('/settings?saved=picture-removed#profile', 303)
  }),
)
