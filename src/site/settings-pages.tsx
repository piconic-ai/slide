/** @jsxImportSource hono/jsx */
import { html } from 'hono/html'
import { accountDeletion, logoutForm } from '../decks/account-forms'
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
import { peopleList } from './settings-people'
import { SERVICE_NAME } from './service'
import { frameHelpLink } from '../help/frame-links'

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
  preferences: ReturnType<typeof html>
  agents: AgentSettings
  /** What the person can take out of the service; none shows no such place. */
  dataExport?: DataExportView
}>

const mutesSection = (owner: SettingsOwner, lang: Lang) => {
  const t = text[lang]
  return html`<section class="panel" id="mutes">
    <h2>${t.muted}</h2>
    ${frameHelpLink('settings-mutes', lang)}
    ${peopleList(
      owner.muted.map(({ handle }) => handle),
      '/mutes',
      t.release,
      t.noneMuted,
    )}
  </section>`
}

/** The screen language: the current one pressed, the other a link. */
const languageSection = (lang: Lang, url: URL) =>
  html`<section class="panel" id="language">
    <h2>${text[lang].language}</h2>
    <p class="choice-row">
      ${LANGS.map((choice) =>
        choice === lang
          ? html`<span
              class="button-primary"
              lang="${choice}"
              aria-current="true"
              >${LANG_NAMES[choice]}</span
            >`
          : html`<a
              class="button-secondary"
              href="${langHref(url, choice)}"
              lang="${choice}"
              hreflang="${choice}"
              >${LANG_NAMES[choice]}</a
            >`,
      )}
    </p>
  </section>`

const leaveSection = (owner: SettingsOwner, lang: Lang) =>
  html`<section class="panel" id="leave">
    <h2>${text[lang].leave}</h2>
    ${frameHelpLink('settings-leave', lang)}
    ${accountDeletion(owner.login, lang, owner.dataExport ? { exportHref: '/settings#export' } : {})}
  </section>`

/**
 * The author's settings, each part a frame of its own: the profile, the
 * account with the place to export one's data under it (when there is
 * something to offer), putting slides up from an AI agent, the people
 * blocked, the people muted, notifications,
 * the language, the account, and last the way to leave the service. `url`
 * is the page itself, which the language choice reopens.
 */
export const settingsBody = (owner: SettingsOwner, lang: Lang, url: URL) =>
  html`${(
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
      {owner.preferences} {languageSection(lang, url)}
      {leaveSection(owner, lang)}
    </>
  )}`
