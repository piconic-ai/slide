/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { EmptyNote } from '@/components/EmptyNote'
import type { Child } from 'hono/jsx'
import { ProfileTabs } from '@/components/ProfileTabs'
import { websiteLabel } from '../profile/profile-lines'
import type { Handle } from '../share/handle'
import { profilePath } from '../share/path'
import { Poster } from '@/components/Poster'
import { SlideCard } from '@/components/SlideCard'
import type { Poster as Shown } from '../site/home-posters'
import { listedDeck } from '../site/listed-slide'
import { type KeptSlides, inLanguage } from '../site/shown-slide'
import { nameDigits } from '../site/name-digits'
import {
  type KeptWords,
  type ShownWords,
  shownWords,
} from '../translations/shown-words'
import { ListTitles } from '@/components/ListTitles'
import type { CommunityTitleTranslation } from '../share/list-title-translation'
import { messages, type Lang } from '../site/i18n'
import {
  coverPath,
  type Community,
  type CommunityRole,
  type CommunityTalk,
} from './community'
import { CommunityLogo } from '@/components/CommunityLogo'
import { logoInput } from './logo'

/** The parts of a community's page, each its own tab. */
export const COMMUNITY_TABS = ['links', 'slides', 'followers'] as const
export type CommunityTab = (typeof COMMUNITY_TABS)[number]

const text = messages({
  ja: {
    cover: (name: string) => `${name} のカバー画像`,
    edit: 'コミュニティを編集',
    tabs: 'コミュニティの一覧',
    links: 'リンク',
    slides: 'スライド',
    followers: 'フォロワー',
    add: 'スライドを足す',
    noLinks: 'まだリンクはありません。',
    noSlides: 'まだスライドはありません。',
    luma: 'Luma のカレンダー',
  },
  en: {
    cover: (name: string) => `Cover image of ${name}`,
    edit: 'Edit community',
    tabs: 'Community lists',
    links: 'Links',
    slides: 'Slides',
    followers: 'Followers',
    add: 'Add a slide',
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

/** The picture a community gave itself, as a band over its name (F30-AC97). */
export const communityCover = (
  community: Community,
  lang: Lang,
  { text: name, original }: ShownWords,
) =>
  community.coverAt !== null && (
    <img
      class="cover-image"
      src={coverPath(community.id, community.coverAt)}
      alt={text[lang].cover(name)}
      data-own-label={original && text[lang].cover(original)}
      referrerpolicy="no-referrer"
    />
  )

const outside = (href: string, label: string) => (
  <a href={href} rel="nofollow noopener noreferrer ugc">
    {label}
  </a>
)

/** What a link that gathers slides is called: its site, or its repository. */
export const communityLinkLabel = (
  link: Community['links'][number],
  lang: Lang,
) => {
  if (link.kind === 'luma') return text[lang].luma
  return link.kind === 'github' ? link.url.slice('https://'.length) : link.host
}

/** Its handle, and where it is elsewhere: its links, then its other links. */
function places(community: Community, lang: Lang) {
  const links = community.links.map((link) =>
    outside(link.url, communityLinkLabel(link, lang)),
  )
  const sites = community.sites.map((site) => outside(site, websiteLabel(site)))
  return (
    <ul class="facts">
      <li>@{community.handle}</li>
      {[...links, ...sites].map((link) => (
        <li>{link}</li>
      ))}
    </ul>
  )
}

/** What the reader may do here. */
export type CommunityReader = Readonly<{
  role: CommunityRole | null
  /** The place of "follow", which the work on following fills. */
  follow: Child
}>

/** To edit, for those who run it, and to add a slide, for whoever helps them too. */
function helpersWays(
  { id, handle }: Community,
  role: CommunityRole,
  lang: Lang,
) {
  const t = text[lang]
  return (
    <div class="gathering-ways">
      {role === 'admin' && (
        <a class="button-secondary" href={communityEditPath(handle)}>
          {t.edit}
        </a>
      )}
      <a
        class="button-secondary"
        href={routeOf('GET /communities/:id/external-talks/new', {
          params: { id: String(id) },
          query: { returnTo: profilePath(handle) },
        })}
      >
        <span aria-hidden="true">+</span>
        {t.add}
      </a>
    </div>
  )
}

/**
 * How a community's page begins (F30-AC97): its name as wide as the page, larger
 * than any other word on it, and under it what it says of itself (plain text, its
 * addresses not made links) and where else it is. No count stands here.
 */
function communityHead(
  community: Community,
  reader: CommunityReader,
  words: KeptWords | undefined,
  lang: Lang,
) {
  const name = shownWords(community.name, words)
  const about = shownWords(community.description ?? '', words, 'text')
  return (
    <div class="community-head">
      <div class="gathering-line">
        <CommunityLogo {...logoInput(community, 48, name)} />
        {reader.follow}
      </div>
      <h1 class="poster-name" {...nameDigits(name)}>
        <span>
          <span data-own-words={name.original}>{name.text}</span>
        </span>
      </h1>
      {about.text && (
        <p class="community-description" data-own-words={about.original}>
          {about.text}
        </p>
      )}
      {places(community, lang)}
      {reader.role !== null && helpersWays(community, reader.role, lang)}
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

/** What the open tab of a community's page lists. */
export type CommunityTabView =
  | Readonly<{
      kind: 'links'
      /** Its gatherings, the newest first. */
      posters: readonly Shown[]
    }>
  | Readonly<{
      kind: 'slides'
      slides: readonly CommunityTalk[]
      translation?: CommunityTitleTranslation
      kept?: KeptSlides
    }>
  /** The followers, which the work on following lists. */
  | Readonly<{ kind: 'followers'; list: Child }>

/** Gatherings under the name of the page, which none of theirs outgrows. */
const gatherings = (posters: readonly Shown[]) => (
  <div class="posters posters-under">
    {posters.map((poster, n) => (
      <Poster poster={poster} place={n === 0 ? 'first' : 'half'} />
    ))}
  </div>
)

function slideList(
  view: Extract<CommunityTabView, { kind: 'slides' }>,
  lang: Lang,
) {
  const slides = view.slides.map((deck) =>
    inLanguage(listedDeck(deck), view.kept),
  )
  const firstCover = slides.findIndex(({ cover }) => cover !== null)
  return (
    <>
      {view.translation && (
        <ListTitles target={lang} {...view.translation.caps} />
      )}
      <div data-list-panel="">
        <ul class="slide-list" aria-label={text[lang].slides}>
          {slides.map((slide, n) => (
            <SlideCard
              slide={slide}
              first={n === firstCover}
              translation={view.translation?.titles.get(
                view.slides[n]!.deploymentId,
              )}
            />
          ))}
        </ul>
      </div>
    </>
  )
}

function tabBody(view: CommunityTabView, lang: Lang) {
  const t = text[lang]
  switch (view.kind) {
    case 'links':
      return view.posters.length === 0 ? (
        <EmptyNote>{t.noLinks}</EmptyNote>
      ) : (
        gatherings(view.posters)
      )
    case 'slides':
      return view.slides.length === 0 ? (
        <EmptyNote>{t.noSlides}</EmptyNote>
      ) : (
        slideList(view, lang)
      )
    case 'followers':
      return view.list
  }
}

/** The title of a community's page: its name. */
export const communityPageTitle = (community: Community) => community.name

/** A community's page: how it begins, its tabs, and what the open one lists. */
export const communityPageBody = (
  input: Readonly<{
    community: Community
    reader: CommunityReader
    counts: CommunityCounts
    view: CommunityTabView
    /** What is kept of its name and of what it says of itself for this reader. */
    words?: KeptWords
  }>,
  lang: Lang,
) => (
  <div class="community-page">
    {communityCover(
      input.community,
      lang,
      shownWords(input.community.name, input.words),
    )}
    {communityHead(input.community, input.reader, input.words, lang)}
    {communityTabs(input.community.handle, input.counts, input.view.kind, lang)}
    {tabBody(input.view, lang)}
  </div>
)
