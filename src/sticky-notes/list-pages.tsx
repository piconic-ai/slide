/** @jsxImportSource hono/jsx */
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { EmptyState } from '@/components/EmptyState'
import { NoteUndoToast } from '@/components/NoteUndoToast'
import { StickyListNote } from '@/components/StickyListNote'
import { StickyListControls } from '@/components/StickyListControls'
import { CompactSlideCover } from '@/components/CompactSlideCover'
import { DeckCover } from '@/components/DeckCover'
import { noteDate } from '../share/dates'
import type { Lang } from '../site/i18n'
import { accountText } from '../site/account-text'
import {
  arrangeNotes,
  copyUrl,
  filterNotes,
  type ListQuery,
  listPath,
  NOTES_PATH,
  notePath,
  type ListNote,
} from './list'
import { AS_SMALL } from '../site/poster-shape'
import { isLongMemo, STICKY_COLORS } from './note-rules'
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

/** The slide that the notes after it are on: its cover and who spoke, or what is left of it. */
function slideHead(row: ListNote, first: boolean, lang: Lang) {
  const { slide, look } = row
  if (look.kind === 'open') {
    const { href, title, cover, ownCover, colours, previewPages, under } =
      look.slide
    return (
      <div class="note-head">
        <h2>
          <CompactSlideCover
            href={href}
            name={title}
            coverUrl={null}
            small={{ cover, own: ownCover, sizes: AS_SMALL, colours, first }}
            previewPages={previewPages}
          />
        </h2>
        {under && <span class="note-by">{under.name}</span>}
      </div>
    )
  }
  const t = listText[lang]
  const title = slide.kind === 'gone' ? slide.title : t.gone
  return (
    <div class="note-head">
      <h2 class="slide note-gone">
        <span class="visually-hidden">{title}</span>
        <DeckCover name={title} coverUrl={null} />
      </h2>
      {slide.kind === 'gone' && (
        <>
          {slide.author && (
            <span class="note-by">
              {('deckId' in row ? '@' : '') + slide.author}
            </span>
          )}
          <span class="note-status">{t.gone}</span>
        </>
      )}
    </div>
  )
}

/** What the notes after it have in common: their slide, their day or their color. */
function heads(
  notes: readonly ListNote[],
  query: ListQuery,
  lang: Lang,
  now: number,
) {
  const arrangement = arrangeNotes(notes, query.arrange)
  if (arrangement.kind === 'slide') {
    const firstCover = arrangement.groups.findIndex(
      ({ latest: { look } }) =>
        look.kind === 'open' && look.slide.cover !== null,
    )
    return arrangement.groups.map(({ latest, notes }, n) => ({
      head: slideHead(latest, n === firstCover, lang),
      notes,
    }))
  }
  if (arrangement.kind === 'color')
    return arrangement.sections.map(({ key, notes }) => ({
      head: (
        <h2 class="note-head note-common" data-color={key}>
          {stickyText[lang].colors[key]}
        </h2>
      ),
      notes,
    }))
  return arrangement.sections.map(({ notes }) => ({
    head: (
      <h2 class="note-head note-common">
        {noteDate(lang, notes[0].createdAt * 1000, now)}
      </h2>
    ),
    notes,
  }))
}

/** A note on slides nobody can read is only read, whole, and taken away. */
function closedNote(row: ListNote, lang: Lang, query: ListQuery) {
  const t = listText[lang]
  const memo = row.note || t.noMemo
  return (
    <>
      <p class={row.note ? 'note-memo' : 'note-memo note-muted'}>
        <span>{memo}</span>
      </p>
      {query.arrange !== 'slide' && <p class="note-status">{t.gone}</p>}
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

/** One note (F48-AC93), to be written where it is. */
function noteEntry(row: ListNote, lang: Lang, query: ListQuery) {
  const { slide } = row
  return (
    <li
      class="note-entry"
      data-color={row.color}
      data-long={isLongMemo(row.note) ? '' : undefined}
    >
      {slide.kind === 'readable' ? (
        <StickyListNote
          id={row.id}
          title={slide.title}
          page={row.page}
          url={copyUrl(row, slide)}
          path={notePath(slide, row.page)}
          note={row.note}
          color={row.color}
          lang={lang}
        />
      ) : (
        closedNote(row, lang, query)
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
      <div class="note-flow">
        {heads(visible, query, lang, now).map(({ head, notes }) => (
          <section class="note-group">
            {head}
            <ul>{notes.map((row) => noteEntry(row, lang, query))}</ul>
          </section>
        ))}
      </div>
    </div>
  )
}
