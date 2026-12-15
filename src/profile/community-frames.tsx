/** @jsxImportSource hono/jsx */
import { EmptyNote } from '@/components/EmptyNote'
import { adminBadge } from '../communities/admin-badge'
import type { ProfileCommunityTalk } from './communities-store'
import { CommunityLogo } from '@/components/CommunityLogo'
import { logoInput } from '../communities/logo'
import { communityFollowForm } from '../communities/follow-frames'
import type { FollowState } from '../follows/pages'
import { neighbourPages, type PeopleReader } from '../follows/people'
import { coverUrl } from '../share/cover'
import { dayFormats } from '../share/dates'
import type { Handle } from '../share/handle'
import { communitiesPath, profilePath, sharePath } from '../share/path'
import { DeckCard } from '@/components/DeckCard'
import { ListTitleTranslation } from '@/components/ListTitleTranslation'
import type { CommunityTitleTranslation } from '../share/list-title-translation'
import { messages, type Lang } from '../site/i18n'
import { loginPrompt } from '../site/login-prompt'
import type { ProfileCommunity } from './communities-store'

const text = messages({
  ja: {
    none: 'フォロー・管理しているコミュニティは、まだありません。',
    pastEnd: 'このページには、コミュニティがありません。',
    pages: '一覧のページ',
    previous: '前の 50 件',
    next: '次の 50 件',
    talksOf: (name: string) => `${name} の最近のスライド`,
  },
  en: {
    none: 'No communities followed or run yet.',
    pastEnd: 'No communities on this page.',
    pages: 'Pages of the list',
    previous: 'Previous 50',
    next: 'Next 50',
    talksOf: (name: string) => `Recent slides of ${name}`,
  },
})

export type CommunitiesReader = PeopleReader

const rowFollowState = (
  community: ProfileCommunity,
  reader: CommunitiesReader,
): FollowState => {
  if (reader.kind === 'signed-out') return 'signed-out'
  if (reader.kind === 'stopped') return 'none'
  return community.followedByViewer ? 'following' : 'can-follow'
}

const talkCard = (
  talk: ProfileCommunityTalk,
  list: CommunitiesList,
  lang: Lang,
) => {
  const { contentBase, translation } = list
  const at = new Date(talk.publishedAt * 1000)
  return (
    <DeckCard
      translation={translation?.titles.get(talk.deploymentId)}
      deck={{
        name: talk.title ?? talk.slug,
        href: sharePath(talk.handle, talk.slug),
        coverUrl: contentBase
          ? coverUrl(contentBase, talk.deploymentId, talk.coverPath)
          : null,
      }}
    >
      <>
        <a href={profilePath(talk.handle)}>@{talk.handle}</a> ·{' '}
        <time datetime={at.toISOString()}>{dayFormats[lang].format(at)}</time>
      </>
    </DeckCard>
  )
}

/**
 * One community the author follows or runs: its logo, its name to its page, the key
 * when the author runs it (F30-AC34), the reader's own "follow", and its
 * newest slides (F31-AC8). No count of followers or events.
 */
function communityRow(
  community: ProfileCommunity,
  list: CommunitiesList,
  lang: Lang,
) {
  const talks = list.talks.get(community.id) ?? []
  return (
    <li class="followed-community">
      <div class="followed-community-head">
        <CommunityLogo {...logoInput(community, 48)} />
        <span class="followed-community-name">
          <a href={profilePath(community.handle)}>{community.name}</a>
          {community.admin && <> {adminBadge(lang)}</>}
        </span>
        {communityFollowForm(
          rowFollowState(community, list.reader),
          community,
          communitiesPath(list.handle),
          lang,
        )}
      </div>
      {talks.length > 0 && (
        <ul
          class="deck-grid deck-grid-4"
          aria-label={text[lang].talksOf(community.name)}
        >
          {talks.map((talk) => talkCard(talk, list, lang))}
        </ul>
      )}
    </li>
  )
}

/** What the communities tab lists, one page of it. */
export type CommunitiesList = Readonly<{
  handle: Handle
  communities: readonly ProfileCommunity[]
  /** The newest slides of each community, by its number. */
  talks: ReadonlyMap<number, readonly ProfileCommunityTalk[]>
  translation?: CommunityTitleTranslation
  page: number
  /** How many communities the whole list has, over all its pages. */
  total: number
  reader: CommunitiesReader
  contentBase: URL | null
}>

/**
 * What `/@handle/communities` shows under the tabs: the communities the
 * author follows or runs, each once, the newest follow or admin first, one
 * under another (F31-AC8), with the way to the pages before and after.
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
        {list.translation && (
          <ListTitleTranslation target={lang} {...list.translation.caps} />
        )}
        {list.communities.length > 0 ? (
          <ul class="followed-community-list">
            {list.communities.map((community) =>
              communityRow(community, list, lang),
            )}
          </ul>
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
