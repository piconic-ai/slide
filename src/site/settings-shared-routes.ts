import { privatePage } from './private-page-routes'
import type { Context } from 'hono'
import { readTranslationAllowed } from '../translations/author-setting-store'
import { ownerSession, type Owner } from '../auth/owner-session'
import { listDeviceSessions } from '../auth/sessions-store'
import type { DeviceNotice } from './settings-account-frame'
import { accountTitles, signInPrompt } from '../decks/pages'
import { listConnections } from '../mcp/connections-store'
import { mcpResource } from '../mcp/oauth-metadata'
import { readHandle } from '../share/store'
import type { ProfileFields, ProfileProblem } from '../profile/profile-input'
import { readEmail, readProfile, type StoredProfile } from '../profile/store'
import { facePath, faceSourceOf } from '../profile/face'
import { hasSmallPicture, readPictureTime } from '../profile/picture-store'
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

/** What just happened on the page, as far as its forms are concerned. */
export type Outcome = Readonly<{
  /** The profile fields as typed, when a refused form is shown again. */
  fields?: ProfileFields
  problems?: readonly ProfileProblem[]
  saved?: boolean
  picture?: PictureView['result']
  devices?: DeviceNotice
}>

/** The form as it opens: what the author saved, or empty before they did. */
export const savedFields = (profile: StoredProfile | null): ProfileFields => ({
  name: profile?.name ?? '',
  bio: profile?.bio ?? '',
  location: profile?.location ?? '',
  website: profile?.website ?? '',
  links: profile?.links ?? [],
  useGravatar: profile?.useGravatar ?? true,
})

/** Draws the settings page. `outcome` says what its forms just did. */
export async function settingsPage(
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

export const signedOutPage = (c: Context<{ Bindings: Env }>) => {
  const lang = langOf(c)
  return privatePage(
    c,
    accountTitles(lang).signInTitle,
    signInPrompt(lang),
    401,
  )
}
