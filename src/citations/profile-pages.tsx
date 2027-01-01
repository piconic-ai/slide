/** @jsxImportSource hono/jsx */
import { ListTitles } from '@/components/ListTitles'
import { SlideCard } from '@/components/SlideCard'
import { neighbourPages } from '../follows/people'
import { dayFormats } from '../share/dates'
import type { Handle } from '../share/handle'
import type { ListTitle } from '../share/list-title-translation'
import { citationsPath, type CitationList } from '../share/path'
import { messages, type Lang } from '../site/i18n'
import type { ListedSlide } from '../site/listed-slide'
import type { ReceiveCaps } from '../translations/receive-caps'
import { citedTitle } from './cards'
import type { PairRow } from './pair-store'

const text = messages({
  ja: {
    none: {
      cited: '引用されたスライドはまだありません。',
      citing: '引用したスライドはまだありません。',
    },
    pastEnd: 'このページには、引用がありません。',
    pages: '一覧のページ',
    previous: '前の 50 件',
    next: '次の 50 件',
    quoted: (title: string) => `この人の『${title}』を引用`,
    quoting: (title: string) => `この人の『${title}』が引用`,
  },
  en: {
    none: {
      cited: 'No slides have been cited yet.',
      citing: 'No slides have been cited from here yet.',
    },
    pastEnd: 'Nothing is on this page.',
    pages: 'Pages of the list',
    previous: 'Previous 50',
    next: 'Next 50',
    quoted: (title: string) => `Cites this person’s “${title}”`,
    quoting: (title: string) => `Cited by this person’s “${title}”`,
  },
})

/** One pair, as the slide on the other side and what joins it to one of this author. */
export type ListedPair = Readonly<{
  row: PairRow
  slide: ListedSlide
  translation?: ListTitle
}>

/** Under the cover: its title, which deck of this author the pair joins, and the day. */
const noteOf = ({ row, slide }: ListedPair, list: CitationList, lang: Lang) => {
  const t = text[lang]
  const at = new Date(row.at * 1000)
  // A deck without a title is named by its slug, as its own card names it.
  const own = row.ownTitle ?? row.ownSlug
  return (
    <>
      {citedTitle(slide)}
      <p class="citation-line">
        <span>{list === 'cited' ? t.quoted(own) : t.quoting(own)}</span>
        <time datetime={at.toISOString()}>{dayFormats[lang].format(at)}</time>
      </p>
    </>
  )
}

/**
 * A profile's list of citations, one page of it, with the way to the pages
 * before and after.
 */
export function citationListBody(
  list: Readonly<{
    handle: Handle
    list: CitationList
    pairs: readonly ListedPair[]
    /** How titles are translated on this page, where they are. */
    translationCaps?: ReceiveCaps
    page: number
    /** How many pairs the whole list shows, over all its pages. */
    total: number
  }>,
  lang: Lang,
) {
  const t = text[lang]
  const { previous, next } = neighbourPages(list.page, list.total)
  const link = (page: number | null, rel: 'prev' | 'next', label: string) =>
    page !== null && (
      <a rel={rel} href={citationsPath(list.handle, list.list, page)}>
        {label}
      </a>
    )
  return (
    <>
      {list.translationCaps && (
        <ListTitles target={lang} {...list.translationCaps} />
      )}
      {list.pairs.length ? (
        <ul class="slide-list citation-list">
          {list.pairs.map((pair) => (
            <SlideCard
              slide={pair.slide}
              translation={pair.translation}
              note={noteOf(pair, list.list, lang)}
            />
          ))}
        </ul>
      ) : (
        <p class="people-none">
          {list.total === 0 ? t.none[list.list] : t.pastEnd}
        </p>
      )}
      {(previous !== null || next !== null) && (
        <nav class="people-pages" aria-label={t.pages}>
          {link(previous, 'prev', t.previous)} {link(next, 'next', t.next)}
        </nav>
      )}
    </>
  )
}
