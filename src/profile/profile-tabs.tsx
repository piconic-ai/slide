/** @jsxImportSource hono/jsx */
import { ProfileTabs } from '@/components/ProfileTabs'
import type { Handle } from '../share/handle'
import {
  citationsPath,
  communitiesPath,
  peoplePath,
  profilePath,
} from '../share/path'
import { messages, type Lang } from '../site/i18n'

const sections = [
  'slides',
  'communities',
  'following',
  'followers',
  'citing',
  'cited',
] as const
export type ProfileTab = (typeof sections)[number]
export type ProfileCounts = Readonly<Record<ProfileTab, number>>

const labels = messages({
  ja: {
    tabs: 'プロフィールの切り替え',
    slides: 'スライド',
    communities: 'コミュニティ',
    following: 'フォロー中',
    followers: 'フォロワー',
    citing: '引用した',
    cited: '引用された',
  },
  en: {
    tabs: 'Profile sections',
    slides: 'Slides',
    communities: 'Communities',
    following: 'Following',
    followers: 'Followers',
    citing: 'Citing',
    cited: 'Cited',
  },
})
export const profileTabName = (tab: ProfileTab, lang: Lang) => labels[lang][tab]
export function profileTabPath(handle: Handle, tab: ProfileTab) {
  switch (tab) {
    case 'slides':
      return profilePath(handle)
    case 'communities':
      return communitiesPath(handle)
    case 'following':
    case 'followers':
      return peoplePath(handle, tab)
    case 'citing':
    case 'cited':
      return citationsPath(handle, tab)
  }
}
export function profileTabs(
  handle: Handle,
  counts: ProfileCounts,
  current: ProfileTab,
  lang: Lang,
) {
  return (
    <ProfileTabs __instanceId="ProfileTabs_profile" label={labels[lang].tabs}>
      {sections.map((tab) => (
        <a
          href={profileTabPath(handle, tab)}
          aria-current={tab === current ? 'page' : undefined}
        >
          {profileTabName(tab, lang)} <span class="count">{counts[tab]}</span>
        </a>
      ))}
    </ProfileTabs>
  )
}
