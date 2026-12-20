/** @jsxImportSource hono/jsx */
import { translationPreference } from '../translations/preference-page'
import { notificationPreferences } from '../notifications/preference-page'
import type { NotificationKind } from '../notifications/notification'
import { accountDeletion } from '../decks/account-forms'
import { LANG_NAMES, LANGS, langHref, messages, type Lang } from './i18n'
import { settingsAgentFrame, type AgentSettings } from './settings-agent-frame'
import {
  settingsAccountFrame,
  type DeviceNotice,
  type DeviceRow,
} from './settings-account-frame'
import { settingsBlocksFrame } from './settings-blocks-frame'
import {
  settingsExportFrame,
  type DataExportView,
} from './settings-export-frame'
import {
  settingsProfileFrame,
  type ProfileFormView,
} from './settings-profile-frame'
import { SettingsPeopleList } from '@/components/SettingsPeopleList'
import { routeOf } from '@/zero/shared'
import { FrameHelpLink } from '@/components/FrameHelpLink'

const text = messages({
  ja: {
    title: '設定',
    muted: 'ミュートしている人',
    noneMuted: 'ミュートしている人はいません。',
    release: {
      label: '解除',
      name: (handle: string) => `@${handle} のミュートを解除`,
    },
    language: '言語',
    leave: '退会',
  },
  en: {
    title: 'Settings',
    muted: 'People you muted',
    noneMuted: 'You haven’t muted anyone.',
    release: {
      label: 'Unmute',
      name: (handle: string) => `Unmute @${handle}`,
    },
    language: 'Language',
    leave: 'Leave the service',
  },
})

export const settingsTitle = (lang: Lang) => text[lang].title

type SettingsOwner = Readonly<{
  login: string
  handle: string
  /** The address they sign in with; shown here and nowhere else. */
  email: string
  /** The devices signed in now, and what was just done to them. */
  devices: readonly DeviceRow[]
  deviceNotice: DeviceNotice
  profileForm: ProfileFormView
  blocked: readonly { handle: string }[]
  muted: readonly { handle: string }[]
  translationAllowed: boolean
  optOuts: readonly NotificationKind[]
  agents: AgentSettings
  /** What the person can take out of the service; none shows no such place. */
  dataExport?: DataExportView
}>

const mutesSection = (owner: SettingsOwner, lang: Lang) => {
  const t = text[lang]
  return (
    <section class="panel" id="mutes">
      <h2>{t.muted}</h2>
      <FrameHelpLink place="settings-mutes" lang={lang} />{' '}
      {owner.muted.length === 0 ? (
        <p>{t.noneMuted}</p>
      ) : (
        <SettingsPeopleList
          rows={owner.muted.map(({ handle }) => ({
            handle,
            releaseName: t.release.name(handle),
            releaseAction: routeOf('POST /mutes/:handle/release', {
              params: { handle },
            }),
          }))}
          releaseLabel={t.release.label}
        />
      )}
    </section>
  )
}

/** The screen language: the current one pressed, the other a link. */
const languageSection = (lang: Lang, url: URL) => (
  <section class="panel" id="language">
    <h2>{text[lang].language}</h2>
    <p class="choice-row">
      {LANGS.map((choice) =>
        choice === lang ? (
          <span class="button-primary" lang={choice} aria-current="true">
            {LANG_NAMES[choice]}
          </span>
        ) : (
          <a
            class="button-secondary"
            href={langHref(url, choice)}
            lang={choice}
            hreflang={choice}
          >
            {LANG_NAMES[choice]}
          </a>
        ),
      )}
    </p>
  </section>
)

const leaveSection = (owner: SettingsOwner, lang: Lang) => (
  <section class="panel" id="leave">
    <h2>{text[lang].leave}</h2>
    <FrameHelpLink place="settings-leave" lang={lang} />{' '}
    {accountDeletion(
      owner.login,
      lang,
      owner.dataExport
        ? { exportHref: routeOf('GET /settings') + '#export' }
        : {},
    )}
  </section>
)

/**
 * The author's settings, each part a frame of its own: the profile, the
 * account with the place to export one's data under it (when there is
 * something to offer), putting slides up from an AI agent, the people
 * blocked, the people muted, notifications,
 * the language, the account, and last the way to leave the service. `url`
 * is the page itself, which the language choice reopens.
 */
export const settingsBody = (owner: SettingsOwner, lang: Lang, url: URL) => (
  <>
    <h1>{text[lang].title}</h1>
    {settingsProfileFrame(owner.profileForm, lang)}
    {settingsAccountFrame(
      {
        handle: owner.handle,
        email: owner.email,
        devices: owner.devices,
        notice: owner.deviceNotice,
      },
      lang,
    )}
    {settingsExportFrame(owner.dataExport ?? null, lang, url)}
    {settingsAgentFrame(lang, owner.agents)}
    {settingsBlocksFrame(owner.blocked, lang)} {mutesSection(owner, lang)}
    {notificationPreferences(owner.optOuts, lang)}
    {translationPreference(owner.translationAllowed, lang)}
    {languageSection(lang, url)}
    {leaveSection(owner, lang)}
  </>
)
