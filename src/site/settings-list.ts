import { routeOf } from '@/zero/shared'
import { messages, type Lang } from './i18n'

/** The pages of the settings, in the order of their list (F03-AC253). */
export const SETTINGS_PATHS = {
  profile: routeOf('GET /settings/profile'),
  notifications: routeOf('GET /settings/notifications'),
  language: routeOf('GET /settings/language'),
  blocks: routeOf('GET /settings/blocks'),
  agents: routeOf('GET /settings/agents'),
  export: routeOf('GET /settings/export'),
  account: routeOf('GET /settings/account'),
} as const

export type SettingsPart = keyof typeof SETTINGS_PATHS

export const SETTINGS_PARTS = Object.keys(SETTINGS_PATHS) as SettingsPart[]

const names = messages({
  ja: {
    profile: 'プロフィール',
    notifications: 'お知らせ',
    language: '言語と翻訳',
    blocks: 'ブロックとミュート',
    agents: 'AI エージェント',
    export: 'データを書き出す',
    account: 'アカウント',
  } satisfies Record<SettingsPart, string>,
  en: {
    profile: 'Profile',
    notifications: 'Notifications',
    language: 'Language and translation',
    blocks: 'Blocking and muting',
    agents: 'AI agents',
    export: 'Export your data',
    account: 'Account',
  } satisfies Record<SettingsPart, string>,
})

export const settingsName = (part: SettingsPart, lang: Lang) =>
  names[lang][part]
