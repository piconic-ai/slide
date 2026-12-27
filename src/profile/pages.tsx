/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { initialOf } from '../follows/people'
import { FollowsYouBadge } from '@/components/FollowsYouBadge'
import { followsYouLabel } from '../follows/pages'
import { FaceImage } from '@/components/FaceImage'
import { messages, type Lang } from '../site/i18n'
import { nameWidth } from '../site/name-width'
import { widthDigits } from '../site/poster-shape'
import { websiteLabel } from './profile-lines'
import type { StoredProfile } from './store'

const text = messages({
  ja: { location: '場所: ' },
  en: { location: 'Location: ' },
})

/** A link the author wrote, to a place outside the service. */
const outsideLink = (address: string) => (
  <a class="tap-area" href={address} rel="nofollow noopener noreferrer ugc">
    {websiteLabel(address)}
  </a>
)

/**
 * An author as their page begins (F21-AC70): their face, their name as large as the
 * room beside it, and in one line under it where else they are found. The initial
 * stays beneath a missing picture.
 */
export function profileCard(
  handle: string,
  profile: StoredProfile | null,
  lang: Lang,
  action: Child = null,
  followsYou = false,
) {
  const name = profile?.name || `@${handle}`
  const links = profile
    ? [profile.website, ...profile.links].filter((link) => link !== null)
    : []
  return (
    <div class="profile-head">
      <span class="portrait portrait-initial" aria-hidden="true">
        {initialOf(profile?.name || handle)}
        {profile?.avatarUrl && (
          <FaceImage src={profile.avatarUrl} className="portrait-image" />
        )}
      </span>
      <h1 class="poster-name profile-name" {...widthDigits(nameWidth(name))}>
        <span>
          <span>{name}</span>
        </span>
      </h1>
      <div class="profile-about">
        {profile?.bio && <p class="profile-bio">{profile.bio}</p>}
        <ul class="facts">
          {profile?.name && <li>@{handle}</li>}
          {profile?.location && (
            <li>
              <span class="visually-hidden">{text[lang].location}</span>
              {profile.location}
            </li>
          )}
          {links.map((link) => (
            <li>{outsideLink(link)}</li>
          ))}
          {followsYou && (
            <li>
              <FollowsYouBadge label={followsYouLabel(lang)} />
            </li>
          )}
        </ul>
      </div>
      {action && <div class="profile-action">{action}</div>}
    </div>
  )
}
