import type { Child } from 'hono/jsx'
import type { Context } from 'hono'
import { currentOwner } from '../auth/owner-middleware'
import type { Owner } from '../auth/owner-session'
import { accountTitles, signInPrompt } from '../decks/pages'
import { facePath, faceSourceOf } from '../profile/face'
import { readPictureTime } from '../profile/picture-store'
import type { ProfileFields, ProfileProblem } from '../profile/profile-input'
import { readProfile, type StoredProfile } from '../profile/store'
import type { Lang } from './i18n'
import { langOf } from './lang'
import { privatePage } from './private-page-routes'
import { SETTINGS_PATHS, type SettingsPart } from './settings-list'
import { settingsBody, settingsTitle } from './settings-pages'
import {
  settingsProfileFrame,
  type PictureView,
} from './settings-profile-frame'

type SettingsContext = Context<{ Bindings: Env }>

/** Asks to sign in, which leads back to `part`, or to the list for null. */
export const signedOutPage = (
  c: SettingsContext,
  part: SettingsPart | null,
) => {
  const lang = langOf(c)
  return privatePage(
    c,
    accountTitles(lang).signInTitle,
    signInPrompt(lang, part ? SETTINGS_PATHS[part] : 'settings'),
    401,
  )
}

/**
 * A page of the settings, which reads only what it shows; `draw` is asked for
 * nobody who is signed out. `part` is null at the settings' own address.
 */
export async function settingsPage(
  c: SettingsContext,
  part: SettingsPart | null,
  draw: (owner: Owner, lang: Lang) => Promise<Child>,
  status: 200 | 400 = 200,
) {
  const owner = await currentOwner(c)
  if (!owner) return signedOutPage(c, part)
  const lang = langOf(c)
  return privatePage(
    c,
    settingsTitle(part, lang),
    settingsBody(part, lang, await draw(owner, lang)),
    status,
  )
}

/** What just happened to the profile, as far as its forms are concerned. */
export type ProfileOutcome = Readonly<{
  /** The fields as typed, when a refused form is shown again. */
  fields?: ProfileFields
  problems?: readonly ProfileProblem[]
  saved?: boolean
  picture?: PictureView['result']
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

/**
 * The profile, which is the first of the settings: a wide screen shows it at
 * their own address too.
 */
export const profilePage = (
  c: SettingsContext,
  part: 'profile' | null,
  outcome: ProfileOutcome,
  status: 200 | 400 = 200,
) =>
  settingsPage(
    c,
    part,
    async (owner, lang) => {
      const [profile, pictureTime] = await Promise.all([
        readProfile(c.env.DB, owner.userId),
        readPictureTime(c.env.DB, owner.userId),
      ])
      const stored = savedFields(profile)
      return settingsProfileFrame(
        {
          fields: outcome.fields ?? stored,
          stored,
          problems: outcome.problems ?? [],
          saved: outcome.saved ?? false,
          picture: {
            // The same address as every other place that shows the face.
            src: profile
              ? profile.avatarUrl
              : facePath(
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
        lang,
      )
    },
    status,
  )
