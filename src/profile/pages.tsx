/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { initialOf } from '../follows/people'
import { FollowsYouBadge } from '@/components/FollowsYouBadge'
import { followsYouLabel } from '../follows/pages'
import { FaceImage } from '@/components/FaceImage'
import { messages, type Lang } from '../site/i18n'
import { websiteLabel } from './profile-lines'
import type { StoredProfile } from './store'

const text = messages({
  ja: {
    location: '場所',
    website: 'Web サイト',
    links: 'SNS',
  },
  en: {
    location: 'Location',
    website: 'Website',
    links: 'Social',
  },
})

/** A link the author wrote, to a place outside the service. */
const outsideLink = (address: string) => (
  <a class="tap-area" href={address} rel="nofollow noopener noreferrer ugc">
    {websiteLabel(address)}
  </a>
)

/** An author's public identity. Their initial stays beneath a missing picture. */
export function profileCard(
  handle: string,
  profile: StoredProfile | null,
  lang: Lang,
  action: Child = null,
  followsYou = false,
) {
  const t = text[lang]
  const name = profile?.name ?? `@${handle}`
  const hasFacts =
    profile && (profile.location || profile.website || profile.links.length > 0)
  return (
    <div class="profile-head">
      <span class="portrait portrait-initial" aria-hidden="true">
        {initialOf(profile?.name ?? handle)}
        {profile?.avatarUrl && (
          <FaceImage src={profile.avatarUrl} className="portrait-image" />
        )}
      </span>
      <div class="profile-body">
        <h1>{name}</h1>
        <p class="card-meta">
          @{handle}
          {followsYou && <FollowsYouBadge label={followsYouLabel(lang)} />}
        </p>
        {profile?.bio && <p class="profile-bio">{profile.bio}</p>}
        {hasFacts && (
          <ul class="facts">
            {profile.location && (
              <li>
                <span class="fact-name">{t.location}</span> {profile.location}
              </li>
            )}
            {profile.website && (
              <li>
                <span class="fact-name">{t.website}</span>{' '}
                {outsideLink(profile.website)}
              </li>
            )}
            {profile.links.length > 0 && (
              <li>
                <span class="fact-name">{t.links}</span>{' '}
                {profile.links.map(outsideLink)}
              </li>
            )}
          </ul>
        )}
      </div>
      {action && <div class="profile-action">{action}</div>}
    </div>
  )
}
