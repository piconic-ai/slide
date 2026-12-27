/** @jsxImportSource hono/jsx */
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { EmptyState } from '@/components/EmptyState'
import { NoteUndoToast } from '@/components/NoteUndoToast'
import { StickyListNote } from '@/components/StickyListNote'
import { StickyListControls } from '@/components/StickyListControls'
import { smallCoverSources } from '../covers/small-cover-path'
import { noteDate } from '../share/dates'
import type { Lang } from '../site/i18n'
import { accountText } from '../site/account-text'
import {
  arrangeNotes,
  copyUrl,
  filterNotes,
  type ListQuery,
  listPath,
  NOTE_COVER_SIZES,
  NOTES_PATH,
  notePath,
  type ListNote,
} from './list'
import { paperClass, STICKY_COLORS } from './note-rules'
import { listText } from './list-text'
import { stickyText } from './viewer-text'

export function notesLogin(lang: Lang) {
  const t = listText[lang]
  return (
    <>
      <h1>{t.title}</h1>
      <p>{t.signIn}</p>
      <a
        class="button-primary"
        href={routeOf('GET /login', { query: { to: NOTES_PATH } })}
      >
        {accountText[lang].signIn}
      </a>
    </>
  )
}

/** What lies under a note: the cover of its slides, or that nobody can read them. */
function noteCover(row: ListNote, lang: Lang) {
  const t = listText[lang]
  const { slide, look } = row
  if (slide.kind !== 'readable' || look.kind !== 'open')
    return <p class="note-gone">{t.gone}</p>
  return (
    <a
      class="note-image"
      href={notePath(slide, row.page)}
      aria-label={
        row.page === null ? t.openCover(slide.title) : t.openPage(slide.title)
      }
    >
      <span class="deck-cover">
        <span class="deck-cover-name" aria-hidden="true">
          {slide.title}
        </span>
        {look.cover && (
          <img
            data-cover=""
            {...smallCoverSources(look.cover, NOTE_COVER_SIZES)}
            alt=""
            loading="lazy"
            referrerpolicy="no-referrer"
          />
        )}
      </span>
    </a>
  )
}

/** The note itself, to be changed where it is, or only removed from what is gone. */
function noteSheet(row: ListNote, lang: Lang, query: ListQuery) {
  const t = listText[lang]
  const { slide, look } = row
  if (slide.kind === 'readable' && look.kind === 'open')
    return (
      <StickyListNote
        id={row.id}
        title={slide.title}
        page={row.page}
        url={copyUrl(row, slide)}
        note={row.note}
        color={row.color}
        lang={lang}
      />
    )
  const memo = row.note || t.noMemo
  return (
    <>
      <p class={paperClass(row.note)}>
        <span>{memo}</span>
      </p>
      <form
        method="post"
        action={
          routeOf('POST /my/sticky-notes/:id/remove', {
            params: { id: row.id },
          }) + listPath(query).slice(NOTES_PATH.length)
        }
      >
        <PageButton
          variant="outline"
          type="submit"
          aria-label={t.remove + ': ' + [...memo].slice(0, 32).join('')}
        >
          {t.remove}
        </PageButton>
      </form>
    </>
  )
}

/** A note stuck on its slides (F48-AC93), and under it which, what page and what day. */
function noteEntry(row: ListNote, lang: Lang, query: ListQuery, now: number) {
  const { slide } = row
  const date = new Date(row.createdAt * 1000)
  return (
    <li class="note-entry" data-color={row.color}>
      {noteCover(row, lang)}
      <div class="note-sheet">{noteSheet(row, lang, query)}</div>
      {slide.kind !== 'hidden' && (
        <p class="note-of">
          <strong>{slide.title}</strong>
          {slide.kind === 'gone' && slide.author && (
            <span>{('deckId' in row ? '@' : '') + slide.author}</span>
          )}
          {row.page !== null && <span>{listText[lang].page(row.page)}</span>}
          {(query.arrange === 'newest' || query.arrange === 'oldest') && (
            <time datetime={date.toISOString()}>
              {noteDate(lang, date.getTime(), now)}
            </time>
          )}
        </p>
      )}
    </li>
  )
}

export function listBody(
  rows: ListNote[],
  query: ListQuery,
  lang: Lang,
  now: number,
) {
  const t = listText[lang]
  const visible = filterNotes(rows, query)
  const arranged = arrangeNotes(visible, query.arrange)
  const choices = (['slide', 'newest', 'oldest', 'color'] as const).map(
    (arrange) => ({
      label: t.arrangements[arrange],
      checked: query.arrange === arrange,
      href: listPath({ ...query, arrange }),
    }),
  )
  return (
    <div class="notes-list">
      <StickyListControls
        lang={lang}
        query={query}
        choices={choices}
        action={NOTES_PATH}
        closeHref={listPath({ ...query, words: '' })}
      />
      <nav class="note-filters" aria-label={stickyText[lang].palette}>
        {[null, ...STICKY_COLORS].map((color) => (
          <a
            class="note-chip"
            data-color={color ?? undefined}
            title={color ? stickyText[lang].colors[color] : undefined}
            href={listPath({ ...query, color })}
            aria-current={color === query.color ? 'true' : undefined}
          >
            {color ? (
              <span class="visually-hidden">
                {stickyText[lang].colors[color]}
              </span>
            ) : (
              t.all
            )}
          </a>
        ))}
      </nav>
      {visible.length > 0 && query.words && (
        <p class="note-muted note-matching">{t.matching(query.words)}</p>
      )}
      {rows.length === 0 ? (
        <EmptyState>
          <p>{t.empty}</p>
          <a class="button-secondary" href={routeOf('GET /')}>
            {t.browse}
          </a>
        </EmptyState>
      ) : (
        visible.length === 0 && (
          <p>
            {query.words ? t.noWords(query.words) : t.noMatch}{' '}
            <a href={listPath({ ...query, words: '', color: null })}>
              {t.clear}
            </a>
          </p>
        )
      )}
      <NoteUndoToast lang={lang} />
      {arranged.length > 0 && (
        <ul class="note-entries">
          {arranged.map((row) => noteEntry(row, lang, query, now))}
        </ul>
      )}
    </div>
  )
}
