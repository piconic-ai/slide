/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { EmptyNote } from '@/components/EmptyNote'
import { neighbourPages } from '../follows/people'
import { messages, type Lang } from '../site/i18n'
import { communityCard } from './card-markup'
import type { CommunityCard } from './community-card'

const text = messages({
  ja: {
    title: '新着のコミュニティ',
    none: 'コミュニティは、まだありません。',
    pastEnd: 'このページには、コミュニティがありません。',
    pages: '一覧のページ',
    previous: '前の 50 件',
    next: '次の 50 件',
  },
  en: {
    title: 'New communities',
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

/**
 * Every community, the newest made first, 50 to a page with the way to the
 * pages around, as a profile's tab of communities pages them (F30-AC47).
 */
export function newCommunitiesBody(
  list: Readonly<{
    cards: readonly CommunityCard[]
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
      <h1>{t.title}</h1>
      {list.cards.length ? (
        <ul class="community-grid">{list.cards.map(communityCard)}</ul>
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
