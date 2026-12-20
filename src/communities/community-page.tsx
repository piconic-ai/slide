/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { EmptyNote } from '@/components/EmptyNote'
import { ExternalAddLink } from '@/components/ExternalAddLink'
import type { Child } from 'hono/jsx'
import { ProfileTabs } from '@/components/ProfileTabs'
import {
  communityExternalCard,
  type ShownExternalTalk,
} from './external-talk-rows'
import { linkCheckPrompt } from '../share/link-check-prompt'
import { externalAddEntry, talkActionPath } from './external-talk-page'
import { eventPagePath } from '../links/link-address'
import { headingOf } from '../links/link-heading'
import { websiteLabel } from '../profile/profile-lines'
import { coverUrl } from '../share/cover'
import { dayFormats } from '../share/dates'
import type { Handle } from '../share/handle'
import type { EventTalk } from '../links/link-page-store'
import { profilePath, sharePath } from '../share/path'
import { CoverArt } from '@/components/CoverArt'
import { CompactDeckCard } from '@/components/CompactDeckCard'
import { compactDeckOf } from '../site/compact-deck-page'
import { DeckCard } from '@/components/DeckCard'
import { ListTitleTranslation } from '@/components/ListTitleTranslation'
import type { CommunityTitleTranslation } from '../share/list-title-translation'
import { messages, type Lang } from '../site/i18n'
import {
  communityCoverOf,
  type Community,
  type CommunityLink,
  type CommunityRole,
  type CommunityTalk,
} from './community'
import { CommunityLogo } from '@/components/CommunityLogo'
import { logoInput } from './logo'

/** The parts of a community's page, each its own tab. */
export const COMMUNITY_TABS = ['links', 'slides', 'followers'] as const
export type CommunityTab = (typeof COMMUNITY_TABS)[number]

const HOSTED_PREVIEW_LIMIT = 6

const text = messages({
  ja: {
    cover: (name: string) => `${name} のカバー画像`,
    edit: 'コミュニティを編集',
    tabs: 'コミュニティの一覧',
    links: 'リンク',
    slides: 'スライド',
    followers: 'フォロワー',
    addUnlisted: '一覧にない回にスライドを足す',
    more: (count: number) => `ほか ${count} 本`,
    region: (name: string) => `${name} のスライド`,
    noLinks: 'まだリンクはありません。',
    noSlides: 'まだスライドはありません。',
    luma: 'Luma のカレンダー',
  },
  en: {
    addUnlisted: 'Add a slide to an unlisted gathering',
    cover: (name: string) => `Cover image of ${name}`,
    edit: 'Edit community',
    tabs: 'Community lists',
    links: 'Links',
    slides: 'Slides',
    followers: 'Followers',
    more: (count: number) => `${count} more`,
    region: (name: string) => `Slides of ${name}`,
    noLinks: 'No links yet.',
    noSlides: 'No slides yet.',
    luma: 'Luma calendar',
  },
})

/** The path of a tab of a community's page. */
export const communityTabPath = (handle: Handle, tab: CommunityTab) =>
  tab === 'links' ? profilePath(handle) : `${profilePath(handle)}/${tab}`

/** The path of a community's editing page. */
export const communityEditPath = (handle: Handle) =>
  `${profilePath(handle)}/edit`

/** A community's cover: the uploaded one, or the default pattern (D-46). */
export const communityCover = (community: Community, lang: Lang) => (
  <CoverArt
    cover={communityCoverOf(community)}
    label={text[lang].cover(community.name)}
  />
)

const outside = (href: string, label: string) => (
  <a href={href} rel="nofollow noopener noreferrer ugc">
    {label}
  </a>
)

/** Where the community is elsewhere: its links, then its other links. */
function places(community: Community, lang: Lang) {
  const links = community.links.map((link) =>
    link.kind === 'luma'
      ? outside(link.url, text[lang].luma)
      : outside(
          link.url,
          link.kind === 'github'
            ? link.url.slice('https://'.length)
            : link.host,
        ),
  )
  const sites = community.sites.map((site) => outside(site, websiteLabel(site)))
  return (
    <ul class="community-places">
      <li>@{community.handle}</li>
      {[...links, ...sites].map((link) => (
        <li>{link}</li>
      ))}
    </ul>
  )
}

/** What the reader may do, beside the head. */
export type CommunityReader = Readonly<{
  role: CommunityRole | null
  /** The place of "follow", which the work on following fills. */
  follow: Child
}>

/**
 * The head of a community's page (F30-AC67): its logo, name, description
 * (plain text, its addresses not made links), handle and links, then "edit"
 * for its admins and the place of "follow". No count stands here.
 */
function communityHead(
  community: Community,
  reader: CommunityReader,
  lang: Lang,
) {
  return (
    <div class="profile-head community-head">
      <CommunityLogo {...logoInput(community, 96)} />
      <div class="profile-body">
        <h1>{community.name}</h1>
        {community.description && (
          <p class="community-description">{community.description}</p>
        )}
        {places(community, lang)}
      </div>
      {(reader.role === 'admin' || reader.follow) && (
        <div class="profile-action community-actions">
          {reader.role === 'admin' && (
            <a
              class="button-secondary"
              href={communityEditPath(community.handle)}
            >
              {text[lang].edit}
            </a>
          )}
          {reader.follow}
        </div>
      )}
    </div>
  )
}

/** How many of each a community has, as the reader may see them. */
export type CommunityCounts = Readonly<Record<CommunityTab, number>>

function communityTabs(
  handle: Handle,
  counts: CommunityCounts,
  current: CommunityTab,
  lang: Lang,
) {
  const t = text[lang]
  return (
    <ProfileTabs __instanceId="ProfileTabs_community" label={t.tabs}>
      {COMMUNITY_TABS.map((tab) => (
        <a
          href={communityTabPath(handle, tab)}
          aria-current={tab === current ? 'page' : undefined}
        >
          {t[tab]} <span class="count">{counts[tab]}</span>
        </a>
      ))}
    </ProfileTabs>
  )
}

const talkCard = (
  talk: CommunityTalk,
  contentBase: URL | null,
  lang: Lang,
  translation?: CommunityTitleTranslation,
) => {
  const name = talk.title ?? talk.slug
  const at = new Date(talk.publishedAt * 1000)
  return (
    <DeckCard
      translation={translation?.titles.get(talk.deploymentId)}
      deck={{
        name,
        href: sharePath(talk.handle, talk.slug),
        coverUrl: contentBase
          ? coverUrl(contentBase, talk.deploymentId, talk.coverPath)
          : null,
      }}
    >
      <>
        <a href={profilePath(talk.handle)}>@{talk.handle}</a>
        {' · '}
        <time datetime={at.toISOString()}>{dayFormats[lang].format(at)}</time>
      </>
    </DeckCard>
  )
}

type ShownMeeting = Omit<CommunityLink, 'externalTalks' | 'talks'> & {
  talks: readonly (EventTalk & {
    removeLink?: { id: number; communityId: number }
  })[]
  addTo: {
    communityId: number
    meetingUrl: string
    fromGathered: boolean
  } | null
  externalTalkCount: number
  externalTalks: readonly ShownExternalTalk[]
}

export function previewTalks(link: ShownMeeting) {
  return link.talks.slice(0, HOSTED_PREVIEW_LIMIT)
}

function linkRow(
  event: ShownMeeting,
  returnTo: string,
  contentBase: URL | null,
  lang: Lang,
  translation?: CommunityTitleTranslation,
) {
  const t = text[lang]
  const name = headingOf(event)
  const href = eventPagePath(event.url)
  const shown = previewTalks(event)
  const more =
    event.talks.length -
    shown.length +
    event.externalTalkCount -
    event.externalTalks.length
  return (
    <section class="community-event">
      <div class="community-event-head">
        <h2>
          <a href={href}>{name}</a>
        </h2>
        {event.addTo && (
          <ExternalAddLink
            {...externalAddEntry(event.addTo.communityId, lang, {
              ...event.addTo,
              returnTo,
              appearance: 'text',
            })}
          />
        )}
      </div>
      <ul class="deck-grid" aria-label={t.region(name)}>
        {shown.map((talk) => (
          <CompactDeckCard
            key={`${talk.handle}/${talk.slug}`}
            deck={compactDeckOf(talk, contentBase)}
            translation={
              talk.deploymentId
                ? translation?.titles.get(talk.deploymentId)
                : undefined
            }
          >
            {talk.removeLink && (
              <a
                href={talkActionPath(
                  talk.removeLink.communityId,
                  talk.removeLink.id,
                  'remove',
                  returnTo,
                )}
              >
                {lang === 'ja' ? '紐づけを外す' : 'Remove association'}
              </a>
            )}
          </CompactDeckCard>
        ))}
        {event.externalTalks.map((talk) =>
          communityExternalCard(talk, lang, returnTo),
        )}
      </ul>
      {more > 0 && (
        <p class="community-event-more">
          <a href={href}>{t.more(more)}</a>
        </p>
      )}
    </section>
  )
}

/** What the open tab of a community's page lists. */
export type CommunityTabView =
  | Readonly<{
      kind: 'links'
      links: readonly ShownMeeting[]
      translation?: CommunityTitleTranslation
    }>
  | Readonly<{
      kind: 'slides'
      slides: readonly CommunityTalk[]
      translation?: CommunityTitleTranslation
    }>
  /** The followers, which the work on following lists. */
  | Readonly<{ kind: 'followers'; list: Child }>

function tabBody(
  view: CommunityTabView,
  managedCommunityId: number | null,
  returnTo: string,
  contentBase: URL | null,
  lang: Lang,
) {
  const t = text[lang]
  switch (view.kind) {
    case 'links': {
      const rows = view.links.map((link) =>
        linkRow(link, returnTo, contentBase, lang, view.translation),
      )
      return (
        <>
          {view.links.length === 0 ? (
            <EmptyNote>{t.noLinks}</EmptyNote>
          ) : view.translation ? (
            <>
              <ListTitleTranslation target={lang} {...view.translation.caps} />
              <div>{rows}</div>
            </>
          ) : (
            rows
          )}
          {managedCommunityId !== null && (
            <p class="community-add-unlisted">
              <a
                href={routeOf('GET /communities/:id/external-talks/new', {
                  params: { id: String(managedCommunityId) },
                  query: { returnTo },
                })}
              >
                {t.addUnlisted}
              </a>
            </p>
          )}
        </>
      )
    }
    case 'slides':
      return view.slides.length === 0 ? (
        <EmptyNote>{t.noSlides}</EmptyNote>
      ) : (
        <>
          {view.translation && (
            <ListTitleTranslation target={lang} {...view.translation.caps} />
          )}
          <ul class="deck-grid deck-grid-4" aria-label={t.slides}>
            {view.slides.map((talk) =>
              talkCard(talk, contentBase, lang, view.translation),
            )}
          </ul>
        </>
      )
    case 'followers':
      return view.list
  }
}

/** The title of a community's page: its name. */
export const communityPageTitle = (community: Community) => community.name

/**
 * A community's page (F30-AC67): its cover, its head, its tabs, and the
 * open tab's list.
 */
export function communityPageBody(
  input: Readonly<{
    community: Community
    reader: CommunityReader
    counts: CommunityCounts
    view: CommunityTabView
    contentBase: URL | null
  }>,
  lang: Lang,
) {
  return (
    <div class="community-page">
      {communityCover(input.community, lang)}
      {communityHead(input.community, input.reader, lang)}
      {communityTabs(
        input.community.handle,
        input.counts,
        input.view.kind,
        lang,
      )}
      {tabBody(
        input.view,
        input.reader.role ? input.community.id : null,
        profilePath(input.community.handle),
        input.contentBase,
        lang,
      )}
      {input.view.kind === 'links' &&
        input.view.links.some((link) => link.externalTalks.length > 0) &&
        linkCheckPrompt(lang)}
    </div>
  )
}
