/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { EmptyNote } from '@/components/EmptyNote'
import { adminBadge } from '../communities/admin-badge'
import type { ProfileCommunityTalk } from './communities-store'
import { FollowOffer } from '@/components/FollowOffer'
import { Poster } from '@/components/Poster'
import { posterInLanguage, posterOf } from '../site/home-posters'
import { type KeptSlides, inLanguage } from '../site/shown-slide'
import { neighbourPages, type PeopleReader } from '../follows/people'
import type { Handle } from '../share/handle'
import { communitiesPath, profilePath } from '../share/path'
import { messages, type Lang } from '../site/i18n'
import { loginPrompt } from '../site/login-prompt'
import type { ProfileCommunity } from './communities-store'
import type { KeptWords } from '../translations/shown-words'

const text = messages({
  ja: {
    none: 'フォロー・管理しているコミュニティは、まだありません。',
    pastEnd: 'このページには、コミュニティがありません。',
    pages: '一覧のページ',
    previous: '前の 50 件',
    next: '次の 50 件',
  },
  en: {
    none: 'No communities followed or run yet.',
    pastEnd: 'No communities on this page.',
    pages: 'Pages of the list',
    previous: 'Previous 50',
    next: 'Next 50',
  },
})

export type CommunitiesReader = PeopleReader

/**
 * One community the author follows or runs: its name to its page, the key when the
 * author runs it (F30-AC34), the reader's own "follow", and under them its newest
 * slides (F31-AC20). No count of followers or events.
 */
function communityPoster(
  community: ProfileCommunity,
  list: CommunitiesList,
  lang: Lang,
) {
  const { kind } = list.reader
  const poster = posterInLanguage(
    posterOf({
      title: community.name,
      href: profilePath(community.handle),
      // Its slides are of several events.
      event: null,
      decks: list.talks.get(community.id) ?? [],
      talks: [],
    }),
    list.words,
  )
  const slides = poster.slides.map((slide) => inLanguage(slide, list.kept))
  return (
    <Poster poster={{ ...poster, slides }} place="half">
      <div class="poster-ways">
        {community.admin && adminBadge(lang)}
        {kind !== 'stopped' && (
          <FollowOffer
            lang={lang}
            kind="community"
            handle={community.handle}
            name={poster.title}
            ownName={poster.original}
            following={community.followedByViewer}
            followsYou={false}
            signedIn={kind !== 'signed-out'}
            signIn={routeOf('GET /login', {
              query: { to: communitiesPath(list.handle) },
            })}
          />
        )}
      </div>
    </Poster>
  )
}

/** What the communities tab lists, one page of it. */
export type CommunitiesList = Readonly<{
  handle: Handle
  communities: readonly ProfileCommunity[]
  /** The newest slides of each community, by its number. */
  talks: ReadonlyMap<number, readonly ProfileCommunityTalk[]>
  kept?: KeptSlides
  /** What is kept of their names in the language of the page. */
  words?: KeptWords
  page: number
  /** How many communities the whole list has, over all its pages. */
  total: number
  reader: CommunitiesReader
}>

/**
 * What `/@handle/communities` shows under the tabs: the communities the
 * author follows or runs, each once, the newest follow or admin first
 * (F31-AC20), with the way to the pages before and after.
 * Anyone may read it (F31-AC9).
 */
export function communitiesListFrame(list: CommunitiesList, lang: Lang) {
  const t = text[lang]
  const { previous, next } = neighbourPages(list.page, list.total)
  const link = (page: number | null, rel: 'prev' | 'next', label: string) =>
    page !== null && (
      <a rel={rel} href={communitiesPath(list.handle) + '?page=' + page}>
        {label}
      </a>
    )
  return (
    <>
      {list.reader.kind === 'signed-out' &&
        loginPrompt('follow-community', communitiesPath(list.handle), lang)}
      <section class="followed-communities">
        {list.communities.length > 0 ? (
          <div class="posters posters-under posters-even">
            {list.communities.map((community) =>
              communityPoster(community, list, lang),
            )}
          </div>
        ) : (
          <EmptyNote>{list.total === 0 ? t.none : t.pastEnd}</EmptyNote>
        )}
        {(previous !== null || next !== null) && (
          <nav class="people-pages" aria-label={t.pages}>
            {link(previous, 'prev', t.previous)} {link(next, 'next', t.next)}
          </nav>
        )}
      </section>
    </>
  )
}
