/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { ExternalAddLink } from '@/components/ExternalAddLink'
import { ExternalDocumentCard } from '@/components/ExternalDocumentCard'
import { type EventCommunityView } from '../communities/community'
import {
  externalTalkMenu,
  type ShownExternalTalk,
} from '../communities/external-talk-rows'
import {
  externalAddEntry,
  talkActionPath,
} from '../communities/external-talk-page'
import { CommunityLogo } from '@/components/CommunityLogo'
import { logoInput } from '../communities/logo'
import { CompactDeckCard } from '@/components/CompactDeckCard'
import { ListTitleTranslation } from '@/components/ListTitleTranslation'
import type { CommunityTitleTranslation } from '../share/list-title-translation'
import { compactDeckOf } from '../site/compact-deck-page'
import type { EventCommunity } from '../events/deck-event'
import { groupPageOfHosts } from '../events/event-url'
import { linkCheckPrompt } from '../share/link-check-prompt'
import { CoverArt } from '@/components/CoverArt'
import type { Cover } from '../site/cover-pattern'
import { messages, type Lang } from '../site/i18n'
import { headingOf, type NamedEvent } from './link-heading'
import type { EventTalk } from './link-page-store'

const text = messages({
  ja: {
    cover: (name: string) => `${name} のカバー画像`,
    talks: 'スライド',
    noCommunity: 'このグループのコミュニティはまだありません',
    create: '作る',
  },
  en: {
    cover: (name: string) => `Cover image of ${name}`,
    talks: 'Slides',
    noCommunity: 'This group has no community yet',
    create: 'Create',
  },
})

/** What the page of the links to one address shows. */
export type LinkPageView = Readonly<{
  translation?: CommunityTitleTranslation
  path: string
  /** What the heading is made of: an event, or a link that is none. */
  event: NamedEvent
  /** Where the page leads readers: the address's own page (F45-AC42). */
  source: string
  externalTalks: readonly Pick<
    ShownExternalTalk,
    'id' | 'url' | 'title' | 'presenter' | 'managedCommunityId'
  >[]
  talks: readonly (EventTalk & {
    removeLink?: { communityId: number; id: number }
  })[]
  /** The hosts the links of the talks were written with. */
  linkHosts: ReadonlySet<string>
  /** The community the link is in, with its cover; null for none (F45-AC17). */
  community: (EventCommunityView & EventCommunity & { cover: Cover }) | null
  /** Where covers load from; without one the cards show the names alone. */
  contentBase: URL | null
  addTo: readonly {
    id: number
    name: string
    meetingUrl: string
    fromGathered: boolean
  }[]
}>

/**
 * For an event of a group with no community, the way to make one: only when
 * its links name one group.
 */
const communityPrompt = (view: LinkPageView, lang: Lang) => {
  const group =
    view.community === null
      ? groupPageOfHosts(view.event.service, view.linkHosts)
      : null
  if (group === null) return ''
  const t = text[lang]
  return (
    <p class="event-community-prompt">
      {t.noCommunity}{' '}
      <a
        class="button-secondary"
        href={routeOf('GET /communities/new', { query: { link: group } })}
      >
        {t.create}
      </a>
    </p>
  )
}

/** The title of the page: its heading. */
export const linkPageTitle = (event: NamedEvent) => headingOf(event)

/**
 * The cover, logo and name of the community the link is in, the name
 * leading to its page (F45-AC17); nothing for a link in none.
 */
const communityHead = (view: LinkPageView, lang: Lang) =>
  view.community === null ? (
    ''
  ) : (
    <>
      <CoverArt
        cover={view.community.cover}
        label={text[lang].cover(view.community.name)}
      />
      <p class="event-community">
        <CommunityLogo {...logoInput(view.community, 28)} />
        <a href={view.community.href}>{view.community.name}</a>
      </p>
    </>
  )

/**
 * The page of the links to one address: the community it is in, the
 * heading, the way to the address's own page, which is never fetched and
 * which the reader checks before following (F45-AC16, F45-AC30), then the
 * slides as cards. No date or place: the service does not know them.
 */
export function linkPageBody(view: LinkPageView, lang: Lang) {
  const t = text[lang]
  return (
    <>
      <div class="event-page">
        {communityHead(view, lang)}
        <header class="event-head">
          <div class="event-heading-row">
            <h1>{headingOf(view.event)}</h1>
            <a
              class="button-secondary"
              href={view.source}
              rel="noopener nofollow ugc"
              data-link-check=""
              aria-haspopup="dialog"
            >
              {lang === 'ja' ? 'リンク先を見る ↗' : 'View source ↗'}
            </a>
          </div>
          {communityPrompt(view, lang)}
        </header>
        <section class="event-talks">
          <header class="external-talks-heading">
            {view.addTo.map((community) => (
              <ExternalAddLink
                key={community.id}
                {...externalAddEntry(community.id, lang, {
                  meetingUrl: community.meetingUrl,
                  fromGathered: community.fromGathered,
                  communityName:
                    view.addTo.length > 1 ? community.name : undefined,
                  returnTo: view.path,
                })}
              />
            ))}
          </header>
          {view.translation && (
            <ListTitleTranslation target={lang} {...view.translation.caps} />
          )}
          <ul class="deck-grid" aria-label={t.talks}>
            {view.talks.map((talk) => (
              <CompactDeckCard
                key={`${talk.handle}/${talk.slug}`}
                deck={compactDeckOf(talk, view.contentBase)}
                translation={
                  talk.deploymentId
                    ? view.translation?.titles.get(talk.deploymentId)
                    : undefined
                }
              >
                {talk.removeLink && (
                  <a
                    href={talkActionPath(
                      talk.removeLink.communityId,
                      talk.removeLink.id,
                      'remove',
                      view.path,
                    )}
                  >
                    {lang === 'ja' ? '紐づけを外す' : 'Remove association'}
                  </a>
                )}
              </CompactDeckCard>
            ))}
            {view.externalTalks.map((talk, index) => (
              <ExternalDocumentCard
                key={talk.id}
                talk={talk}
                anchor={index === 0 ? 'external-talks' : undefined}
              >
                {externalTalkMenu(talk, lang, view.path)}
              </ExternalDocumentCard>
            ))}
          </ul>
        </section>
      </div>
      {linkCheckPrompt(lang)}
    </>
  )
}
