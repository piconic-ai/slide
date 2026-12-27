/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { EmptyNote } from '@/components/EmptyNote'
import { neighbourPages, type PeopleReader } from '../follows/people'
import { messages, type Lang } from '../site/i18n'
import { CommunityLogo } from '@/components/CommunityLogo'
import { FollowOffer } from '@/components/FollowOffer'
import { profilePath } from '../share/path'
import { loginPrompt } from '../site/login-prompt'
import { nameWidth } from '../site/name-width'
import { widthDigits } from '../site/poster-shape'
import type { ListedCommunity } from './community'
import { logoInput } from './logo'

const text = messages({
  ja: {
    title: 'コミュニティ',
    none: 'コミュニティは、まだありません。',
    pastEnd: 'このページには、コミュニティがありません。',
    pages: '一覧のページ',
    previous: '前の 50 件',
    next: '次の 50 件',
  },
  en: {
    title: 'Communities',
    none: 'No communities yet.',
    pastEnd: 'No communities on this page.',
    pages: 'Pages of the list',
    previous: 'Previous 50',
    next: 'Next 50',
  },
})

export const newCommunitiesTitle = (lang: Lang) => text[lang].title

const pagePath = (page: number) =>
  page === 1
    ? routeOf('GET /communities')
    : routeOf('GET /communities', { query: { page: String(page) } })

/** Who reads the list: whether they can follow, and whom they do already. */
export type CommunitiesReader = PeopleReader &
  Readonly<{ following: ReadonlySet<number> }>

/** A community as its logo and its name (F30-AC99), and the "+" to follow it. */
const communityName = (
  community: ListedCommunity,
  reader: CommunitiesReader,
  lang: Lang,
) => (
  <li>
    <CommunityLogo {...logoInput(community, 64)} />
    <a
      href={profilePath(community.handle)}
      {...widthDigits(nameWidth(community.name))}
    >
      {community.name}
    </a>
    {reader.kind !== 'stopped' && (
      <FollowOffer
        lang={lang}
        kind="community"
        handle={community.handle}
        name={community.name}
        following={reader.following.has(community.id)}
        followsYou={false}
        signedIn={reader.kind === 'member'}
        signIn={routeOf('GET /login', {
          query: { to: routeOf('GET /communities') },
        })}
      />
    )}
  </li>
)

/**
 * Every community, the newest made first, 50 to a page with the way to the
 * pages around, as a profile's tab of communities pages them (F30-AC47).
 */
export function newCommunitiesBody(
  list: Readonly<{
    communities: readonly ListedCommunity[]
    reader: CommunitiesReader
    page: number
    /** How many communities the whole list has, over all its pages. */
    total: number
  }>,
  lang: Lang,
) {
  const t = text[lang]
  const { previous, next } = neighbourPages(list.page, list.total)
  return (
    <>
      {list.reader.kind === 'signed-out' &&
        loginPrompt('follow-community', routeOf('GET /communities'), lang)}
      <h1>{t.title}</h1>
      {list.communities.length ? (
        <ul class="community-names">
          {list.communities.map((community) =>
            communityName(community, list.reader, lang),
          )}
        </ul>
      ) : (
        <EmptyNote>{list.total === 0 ? t.none : t.pastEnd}</EmptyNote>
      )}
      {(previous !== null || next !== null) && (
        <nav class="people-pages" aria-label={t.pages}>
          {previous !== null && (
            <a rel="prev" href={pagePath(previous)}>
              {t.previous}
            </a>
          )}
          {next !== null && (
            <a rel="next" href={pagePath(next)}>
              {t.next}
            </a>
          )}
        </nav>
      )}
    </>
  )
}
