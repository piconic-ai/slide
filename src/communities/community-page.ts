import { html } from 'hono/html'
import { externalTalkCards, type ShownExternalTalk } from './external-talk-rows'
import { linkCheckPrompt } from '../share/link-check'
import {
  externalAddLink,
  externalAddPath,
  talkActionPath,
} from './external-talk-page'
import { eventPagePath } from '../links/link-address'
import { headingOf } from '../links/link-heading'
import { websiteLabel } from '../profile/profile-lines'
import { coverUrl } from '../share/cover'
import { dayFormats } from '../share/dates'
import type { Handle } from '../share/handle'
import { profilePath, sharePath } from '../share/path'
import { coverOf } from '../site/cover-pattern'
import { compactDeckCard } from '../site/compact-deck-page'
import { deckCard } from '../site/deck-card'
import { messages, type Lang } from '../site/i18n'
import {
  communityCoverOf,
  type Community,
  type CommunityLink,
  type CommunityRole,
  type CommunityTalk,
} from './community'
import { communityStyle } from './community-style'
import { logoOf } from './logo'

/** The parts of a community's page, each its own tab. */
export const COMMUNITY_TABS = ['links', 'slides', 'followers'] as const
export type CommunityTab = (typeof COMMUNITY_TABS)[number]

/** How many slides one link's row shows before "n more" (F30-AC68). */
export const CAROUSEL_TALKS = 6

const text = messages({
  ja: {
    cover: (name: string) => `${name} のカバー画像`,
    edit: 'コミュニティを編集',
    tabs: 'コミュニティの一覧',
    links: 'リンク',
    slides: 'スライド',
    followers: 'フォロワー',
    talks: (count: number) => `スライド ${count} 本`,
    external: (count: number) => `外部のスライド ${count} 本`,
    allExternal: 'リンクページですべて見る',
    addUnlisted: '一覧にない回にスライドを足す',
    more: (count: number) => `ほか ${count} 本`,
    region: (name: string) => `${name} のスライド`,
    previous: '前のスライド',
    next: '次のスライド',
    noLinks: 'まだリンクはありません。',
    noSlides: 'まだスライドはありません。',
    luma: 'Luma のカレンダー',
  },
  en: {
    allExternal: 'View all on the gathering page',
    addUnlisted: 'Add a slide to an unlisted gathering',
    cover: (name: string) => `Cover image of ${name}`,
    edit: 'Edit community',
    tabs: 'Community lists',
    links: 'Links',
    slides: 'Slides',
    followers: 'Followers',
    talks: (count: number) => `${count} ${count === 1 ? 'slide' : 'slides'}`,
    external: (count: number) => `External slides: ${count}`,
    more: (count: number) => `${count} more`,
    region: (name: string) => `Slides of ${name}`,
    previous: 'Previous slides',
    next: 'Next slides',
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
export const communityCover = (community: Community, lang: Lang) =>
  coverOf(communityCoverOf(community), text[lang].cover(community.name))

const outside = (href: string, label: string) =>
  html`<a href="${href}" rel="nofollow noopener noreferrer ugc">${label}</a>`

/** Where the community is elsewhere: its links, then its other links. */
function places(community: Community, lang: Lang) {
  const links = community.links.map((link) =>
    link.host === null
      ? outside(link.url, text[lang].luma)
      : outside(link.url, link.host),
  )
  const sites = community.sites.map((site) => outside(site, websiteLabel(site)))
  return html`<ul class="community-places">
    <li>@${community.handle}</li>
    ${[...links, ...sites].map((link) => html`<li>${link}</li>`)}
  </ul>`
}

/** What the reader may do, beside the head. */
export type CommunityReader = Readonly<{
  role: CommunityRole | null
  /** The place of "follow", which the work on following fills. */
  follow: ReturnType<typeof html> | string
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
  const actions = [
    reader.role === 'admin'
      ? html`<a
          class="button-secondary"
          href="${communityEditPath(community.handle)}"
          >${text[lang].edit}</a
        >`
      : '',
    reader.follow,
  ].filter((action) => action !== '')
  return html`<div class="profile-head community-head">
    ${logoOf(community, 96)}
    <div class="profile-body">
      <h1>${community.name}</h1>
      ${
        community.description
          ? html`<p class="community-description">${community.description}</p>`
          : ''
      }
      ${places(community, lang)}
    </div>
    ${
      actions.length > 0
        ? html`<div class="profile-action community-actions">${actions}</div>`
        : ''
    }
  </div>`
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
  return html`<nav class="profile-tabs" aria-label="${t.tabs}">
    ${COMMUNITY_TABS.map(
      (tab) =>
        html`<a
          href="${communityTabPath(handle, tab)}"
          ${tab === current ? html`aria-current="page"` : ''}
          >${t[tab]} <span class="count">${counts[tab]}</span></a
        >`,
    )}
  </nav>`
}

const talkCard = (talk: CommunityTalk, contentBase: URL | null, lang: Lang) => {
  const name = talk.title ?? talk.slug
  const at = new Date(talk.publishedAt * 1000)
  return deckCard(
    {
      name,
      href: sharePath(talk.handle, talk.slug),
      coverUrl: contentBase
        ? coverUrl(contentBase, talk.deploymentId, talk.coverPath)
        : null,
    },
    html`<a href="${profilePath(talk.handle)}">@${talk.handle}</a> ·
      <time datetime="${at.toISOString()}"
        >${dayFormats[lang].format(at)}</time
      >`,
  )
}

/**
 * One link of the links tab (F30-AC68, F30-AC20): its heading to its page of
 * links (F45), how many slides, and the slides sent sideways, up to
 * CAROUSEL_TALKS, then "n more" to that page. The buttons that send them
 * stay hidden until the page's script finds the row wider than its frame.
 */
type ShownMeeting = Omit<CommunityLink, 'externalTalks' | 'talks'> & {
  talks: readonly (CommunityTalk & {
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
function linkRow(
  event: ShownMeeting,
  index: number,
  returnTo: string,
  contentBase: URL | null,
  lang: Lang,
) {
  const t = text[lang]
  const name = headingOf(event)
  const href = eventPagePath(event.url)
  const shown = event.talks.slice(0, CAROUSEL_TALKS)
  const more = event.talks.length - shown.length
  const regionId = `community-link-${index + 1}`
  return html`<section class="community-event">
    <div class="community-event-head">
      <div>
        <h2><a href="${href}">${name}</a></h2>
        <p class="community-event-count">${t.talks(event.talks.length)}</p>
      </div>
      <div class="carousel-buttons" data-carousel-buttons="${regionId}" hidden>
        <button
          type="button"
          data-carousel-step="-1"
          aria-controls="${regionId}"
          aria-label="${t.previous}"
        >
          ‹
        </button>
        <button
          type="button"
          data-carousel-step="1"
          aria-controls="${regionId}"
          aria-label="${t.next}"
        >
          ›
        </button>
      </div>
    </div>
    <div
      class="carousel"
      id="${regionId}"
      role="region"
      aria-label="${t.region(name)}"
      tabindex="0"
      data-carousel
    >
      <ul>
        ${shown.map((talk) =>
          compactDeckCard(
            {
              name: talk.title ?? talk.slug,
              href: sharePath(talk.handle, talk.slug),
              coverUrl: contentBase
                ? coverUrl(contentBase, talk.deploymentId, talk.coverPath)
                : null,
              deploymentId: talk.deploymentId,
              handle: talk.handle,
              authorHref: profilePath(talk.handle),
              avatarUrl: talk.avatarUrl,
            },
            talk.removeLink
              ? html`<a
                  href="${talkActionPath(talk.removeLink.communityId, talk.removeLink.id, 'remove', returnTo)}"
                  >${lang === 'ja' ? '紐づけを外す' : 'Remove association'}</a
                >`
              : '',
          ),
        )}
        ${
          more > 0
            ? html`<li class="carousel-more">
                <a href="${href}">${t.more(more)}</a>
              </li>`
            : ''
        }
      </ul>
    </div>
    ${
      event.externalTalkCount > 0 || event.addTo !== null
        ? html`<div class="community-external-heading">
              <h3 class="community-event-count">
                ${t.external(event.externalTalkCount)}
              </h3>
              ${
                event.addTo === null
                  ? ''
                  : externalAddLink(event.addTo.communityId, lang, {
                      ...event.addTo,
                      returnTo,
                      appearance: 'text',
                    })
              }
            </div>
            ${event.externalTalks.length > 0 && externalTalkCards(event.externalTalks, lang, returnTo)}
            ${event.externalTalkCount > event.externalTalks.length && html`<p><a href="${href}#external-talks">${t.allExternal}</a></p>`}`
        : ''
    }
  </section>`
}

/** What the open tab of a community's page lists. */
export type CommunityTabView =
  | Readonly<{ kind: 'links'; links: readonly ShownMeeting[] }>
  | Readonly<{ kind: 'slides'; slides: readonly CommunityTalk[] }>
  /** The followers, which the work on following lists. */
  | Readonly<{ kind: 'followers'; list: ReturnType<typeof html> | string }>

function tabBody(
  view: CommunityTabView,
  managedCommunityId: number | null,
  returnTo: string,
  contentBase: URL | null,
  lang: Lang,
) {
  const t = text[lang]
  switch (view.kind) {
    case 'links':
      return html`
        ${
          view.links.length === 0
            ? html`<p class="empty">${t.noLinks}</p>`
            : view.links.map((link, index) =>
                linkRow(link, index, returnTo, contentBase, lang),
              )
        }
        ${
          managedCommunityId === null
            ? ''
            : html`<p class="community-add-unlisted">
                <a
                  href="${externalAddPath(managedCommunityId)}?${new URLSearchParams({ returnTo })}"
                  >${t.addUnlisted}</a
                >
              </p>`
        }
      `
    case 'slides':
      return view.slides.length === 0
        ? html`<p class="empty">${t.noSlides}</p>`
        : html`<ul class="deck-grid deck-grid-4" aria-label="${t.slides}">
            ${view.slides.map((talk) => talkCard(talk, contentBase, lang))}
          </ul>`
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
  return html`${communityStyle}
    <div class="community-page">
      ${communityCover(input.community, lang)}
      ${communityHead(input.community, input.reader, lang)}
      ${communityTabs(input.community.handle, input.counts, input.view.kind, lang)}
      ${tabBody(input.view, input.reader.role ? input.community.id : null, profilePath(input.community.handle), input.contentBase, lang)}
      ${input.view.kind === 'links' && input.view.links.some((link) => link.externalTalks.length > 0) ? linkCheckPrompt(lang) : ''}
    </div>`
}
