/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { CommunityLogo } from '@/components/CommunityLogo'
import { ListTitles } from '@/components/ListTitles'
import { MoreMenu } from '@/components/MoreMenu'
import { SlideCard } from '@/components/SlideCard'
import { type EventCommunityView } from '../communities/community'
import {
  externalAddEntry,
  talkActionPath,
} from '../communities/external-talk-page'
import {
  externalTalkMenu,
  type ShownExternalTalk,
} from '../communities/external-talk-rows'
import { logoInput } from '../communities/logo'
import type { EventCommunity } from '../events/deck-event'
import { groupPageOfHosts } from '../events/event-url'
import { linkCheckPrompt } from '../share/link-check-prompt'
import type { CommunityTitleTranslation } from '../share/list-title-translation'
import { messages, type Lang } from '../site/i18n'
import { listedDeck, listedTalk } from '../site/listed-slide'
import { type KeptSlides, inLanguage } from '../site/shown-slide'
import { nameDigits } from '../site/name-digits'
import { type KeptWords, shownWords } from '../translations/shown-words'
import { eventNameOf, headingOf, type NamedEvent } from './link-heading'
import type { GatheredTalk } from './link-page-store'

const text = messages({
  ja: {
    talks: 'スライド',
    noCommunity: 'コミュニティは、まだありません',
    create: 'コミュニティを作る',
    source: 'リンク先を見る ↗',
    unlink: '紐づけを外す',
  },
  en: {
    talks: 'Slides',
    noCommunity: 'No community yet',
    create: 'Create a community',
    source: 'View source ↗',
    unlink: 'Remove association',
  },
})

/** What the page of the links to one address shows. */
export type LinkPageView = Readonly<{
  translation?: CommunityTitleTranslation
  kept?: KeptSlides
  /** What is kept of the names on the page in the language of its reader. */
  words?: KeptWords
  path: string
  /** What the heading is made of: an event, or a link that is none. */
  event: NamedEvent & Readonly<{ id: number | null }>
  /** Where the page leads readers: the address's own page (F45-AC42). */
  source: string
  externalTalks: readonly Pick<
    ShownExternalTalk,
    'id' | 'url' | 'title' | 'presenter' | 'managedCommunityId'
  >[]
  talks: readonly (GatheredTalk & {
    removeLink?: { communityId: number; id: number }
  })[]
  /** The hosts the links of the talks were written with. */
  linkHosts: ReadonlySet<string>
  /** The community the link is in; null for none (F45-AC55). */
  community: (EventCommunityView & EventCommunity) | null
  addTo: readonly {
    id: number
    name: string
    meetingUrl: string
    fromGathered: boolean
  }[]
}>

/** The title of the page: its heading. */
export const linkPageTitle = (event: NamedEvent) => headingOf(event)

/** Whose gathering it is: a community, by its logo and its name (F45-AC55). */
function communityName(
  community: NonNullable<LinkPageView['community']>,
  words: KeptWords | undefined,
) {
  const name = shownWords(community.name, words)
  return (
    <p>
      <a href={community.href}>
        <CommunityLogo {...logoInput(community, 32, name)} />
        <span data-own-words={name.original}>{name.text}</span>
      </a>
    </p>
  )
}

/**
 * The line over the heading: whose gathering it is, and the ways on. The last
 * leads to the address's own page, which is never fetched and which the reader
 * checks before following (F45-AC56, F45-AC30). No date or place: the service
 * does not know them.
 */
const overHeading = (view: LinkPageView, lang: Lang) => {
  const t = text[lang]
  // An event in no community offers to make one, when its links name one group
  // (F45-AC57).
  const group =
    view.community === null
      ? groupPageOfHosts(view.event.service, view.linkHosts)
      : null
  return (
    <div class="gathering-line">
      {view.community && communityName(view.community, view.words)}
      {group && <p class="no-community">{t.noCommunity}</p>}
      <div class="gathering-ways">
        {group && (
          <a
            class="button-secondary"
            href={routeOf('GET /communities/new', { query: { link: group } })}
          >
            {t.create}
          </a>
        )}
        {view.addTo.map((community) => {
          // Which one it is needs saying only where there are several.
          const name =
            view.addTo.length > 1
              ? shownWords(community.name, view.words)
              : null
          const entry = (communityName: string | undefined) =>
            externalAddEntry(community.id, lang, {
              meetingUrl: community.meetingUrl,
              fromGathered: community.fromGathered,
              communityName,
              returnTo: view.path,
            })
          const { href, label } = entry(name?.text)
          return (
            <a class="button-secondary" href={href}>
              <span aria-hidden="true">+</span>
              <span
                data-own-words={name?.original && entry(name.original).label}
              >
                {label}
              </span>
            </a>
          )
        })}
        <a
          class="button-secondary"
          href={view.source}
          rel="noopener nofollow ugc"
          data-link-check=""
          aria-haspopup="dialog"
        >
          {t.source}
        </a>
      </div>
    </div>
  )
}

/**
 * The page of the links to one address (F45-AC52 to F45-AC58): its name as wide
 * as the page, as on its poster, and everyone's slides, those of authors here
 * before those a community listed from other sites.
 */
export function linkPageBody(view: LinkPageView, lang: Lang) {
  const heading = shownWords(headingOf(view.event), view.words)
  // As the pages of its slides name it (F50-AC313).
  const { text: name } = shownWords(eventNameOf(view.event), view.words)
  const event = { id: view.event.id, name }
  const talks = view.talks.map((talk) =>
    inLanguage(listedDeck(talk, event), view.kept),
  )
  const externalTalks = view.externalTalks.map((talk) =>
    listedTalk(talk, event),
  )
  const { translation } = view
  const firstCover = [...talks, ...externalTalks].findIndex(
    ({ cover }) => cover !== null,
  )
  return (
    <>
      <div class="gathering">
        {overHeading(view, lang)}
        <h1 class="poster-name" {...nameDigits(heading)}>
          <span>
            <span data-own-words={heading.original}>{heading.text}</span>
          </span>
        </h1>
        {translation && <ListTitles target={lang} {...translation.caps} />}
        <div data-list-panel="">
          <ul class="slide-list" aria-label={text[lang].talks}>
            {view.talks.map((talk, n) => (
              <SlideCard
                slide={talks[n]!}
                first={n === firstCover}
                translation={
                  talk.deploymentId === null
                    ? undefined
                    : translation?.titles.get(talk.deploymentId)
                }
              >
                {talk.removeLink && (
                  <MoreMenu lang={lang}>
                    <a
                      href={talkActionPath(
                        talk.removeLink.communityId,
                        talk.removeLink.id,
                        'remove',
                        view.path,
                      )}
                    >
                      {text[lang].unlink}
                    </a>
                  </MoreMenu>
                )}
              </SlideCard>
            ))}
            {view.externalTalks.map((talk, n) => (
              <SlideCard
                slide={externalTalks[n]!}
                first={view.talks.length + n === firstCover}
              >
                {externalTalkMenu(talk, lang, view.path)}
              </SlideCard>
            ))}
          </ul>
        </div>
      </div>
      {linkCheckPrompt(lang)}
    </>
  )
}

/** The names on such a page that its reader may be shown others for. */
export const linkPageNames = (
  view: Pick<LinkPageView, 'event' | 'addTo'> &
    Readonly<{ community: Readonly<{ name: string }> | null | undefined }>,
) => [
  headingOf(view.event),
  ...(view.community ? [view.community.name] : []),
  // The buttons name them only where there are several.
  ...(view.addTo.length > 1 ? view.addTo : []).map(({ name }) => name),
]
