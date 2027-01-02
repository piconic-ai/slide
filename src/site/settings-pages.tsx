/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { translationPreference } from '../translations/preference-page'
import { accountDeletion } from '../decks/account-forms'
import { LANG_NAMES, LANGS, langHref, messages, type Lang } from './i18n'
import {
  settingsAccountFrame,
  type AccountView,
} from './settings-account-frame'
import { settingsBlocksFrame } from './settings-blocks-frame'
import {
  SETTINGS_PARTS,
  SETTINGS_PATHS,
  settingsName,
  type SettingsPart,
} from './settings-list'
import { SettingsPeopleList } from '@/components/SettingsPeopleList'
import { routeOf } from '@/zero/shared'
import { FrameHelpLink } from '@/components/FrameHelpLink'

const text = messages({
  ja: {
    title: '設定',
    shown: '(表示中)',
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
    shown: '(shown)',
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

/** The title of a page of the settings; null for the list of them. */
export const settingsTitle = (part: SettingsPart | null, lang: Lang) =>
  text[lang].title + (part ? ': ' + settingsName(part, lang) : '')

/**
 * The names of all parts. At the settings' own address no page is the current
 * one; what a wide screen shows beside the list is told in words, which a
 * narrow one, where the list is alone, leaves out.
 */
const list = (part: SettingsPart | null, lang: Lang) => (
  <nav class="settings-list" aria-label={text[lang].title}>
    <ul role="list">
      {SETTINGS_PARTS.map((name, index) => (
        <li>
          <a
            href={SETTINGS_PATHS[name]}
            aria-current={name === part ? 'page' : undefined}
          >
            {settingsName(name, lang)}
            {!part && index === 0 && (
              <span class="visually-hidden settings-shown">
                {text[lang].shown}
              </span>
            )}
          </a>
        </li>
      ))}
    </ul>
  </nav>
)

/**
 * A page of the settings: the list of all of them, and one beside it. On a
 * narrow screen there is room for one of the two, which is the list at the
 * settings' own address (`part` is null, and what a wide screen shows beside the
 * list is the first of them) and the one that was chosen at any other.
 */
export const settingsBody = (
  part: SettingsPart | null,
  lang: Lang,
  content: Child,
) => (
  <div class={part ? 'settings' : 'settings settings-top'}>
    {part ? (
      <p class="settings-title">
        <a class="back-link" href={routeOf('GET /settings')}>
          {text[lang].title}
        </a>
      </p>
    ) : (
      <h1 class="settings-title">{text[lang].title}</h1>
    )}
    {list(part, lang)}
    <div class="settings-part">
      {part ? (
        <h1>{settingsName(part, lang)}</h1>
      ) : (
        <h2>{settingsName(SETTINGS_PARTS[0], lang)}</h2>
      )}
      {content}
    </div>
  </div>
)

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

/**
 * The language the person reads the service in, and whether their slides are
 * translated for others. `url` is the page itself, which the choice reopens.
 */
export const languageSettings = (allowed: boolean, lang: Lang, url: URL) => (
  <>
    {languageSection(lang, url)}
    {translationPreference(allowed, lang)}
  </>
)

type People = readonly Readonly<{ handle: string }>[]

const mutesSection = (muted: People, lang: Lang) => {
  const t = text[lang]
  return (
    <section class="panel" id="mutes">
      <h2>{t.muted}</h2>
      {muted.length === 0 ? (
        <p>{t.noneMuted}</p>
      ) : (
        <SettingsPeopleList
          rows={muted.map(({ handle }) => ({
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

/**
 * The people blocked, and under them the people muted (F32-AC13), after the way
 * to read what the two are.
 */
export const peopleSettings = (blocked: People, muted: People, lang: Lang) => (
  <>
    <FrameHelpLink place="settings-blocks" lang={lang} />{' '}
    {settingsBlocksFrame(blocked, lang)} {mutesSection(muted, lang)}
  </>
)

/** Who the account is, and last the way to leave the service. */
export const accountSettings = (
  account: AccountView & Readonly<{ login: string }>,
  lang: Lang,
) => (
  <>
    {settingsAccountFrame(account, lang)}
    <section class="panel" id="leave">
      <h2 class="danger-title">{text[lang].leave}</h2>
      <FrameHelpLink place="settings-leave" lang={lang} />{' '}
      {accountDeletion(account.login, lang, {
        exportHref: SETTINGS_PATHS.export,
      })}
    </section>
  </>
)
