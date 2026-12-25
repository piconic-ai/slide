/** @jsxImportSource hono/jsx */
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { EmptyState } from '@/components/EmptyState'
import { NoteUndoToast } from '@/components/NoteUndoToast'
import { StickyListNote } from '@/components/StickyListNote'
import { StickyListControls } from '@/components/StickyListControls'
import { DeckCover } from '@/components/DeckCover'
import { noteDate } from '../share/dates'
import { dayColumnWidth } from './day-width'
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
import { STICKY_COLORS } from './note-rules'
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

function slideHeading(row: ListNote, lang: Lang) {
  const { slide, look } = row
  const t = listText[lang]
  if (slide.kind === 'hidden') return <h2>{t.gone}</h2>
  const author = slide.author && (
    <span class="card-author">
      {look.kind === 'open' && (
        <span class="card-author-face" aria-hidden="true">
          {[...slide.author][0].toUpperCase()}
          {look.author.kind === 'picture' && (
            <img data-cover="" src={look.author.url} alt="" loading="lazy" />
          )}
        </span>
      )}
      {('deckId' in row ? '@' : '') + slide.author}
    </span>
  )
  if (slide.kind === 'gone' || look.kind === 'closed')
    return (
      <header>
        <h2>{slide.title}</h2>
        {author}
        <span class="note-status">{t.gone}</span>
      </header>
    )
  return (
    <a class="note-slide" href={notePath(slide, null)}>
      <DeckCover
        name={slide.title}
        coverUrl={look.cover.kind === 'image' ? look.cover.url : null}
      />
      <div>
        <h2>{slide.title}</h2>
        {author}
      </div>
    </a>
  )
}

// Newest and oldest carry the day in their headings, and a note on a slide
// the service stopped showing has none.
function showsDay(row: ListNote, query: ListQuery) {
  return (
    (query.arrange === 'slide' || query.arrange === 'color') &&
    row.slide.kind !== 'hidden'
  )
}

function noteBody(row: ListNote, lang: Lang, query: ListQuery, now: number) {
  const t = listText[lang]
  const { slide, look } = row
  const memo = row.note || t.noMemo
  const date = new Date(row.createdAt * 1000)
  return (
    <li class={'note-entry note-' + row.color}>
      {slide.kind === 'readable' && look.kind === 'open' && (
        <a
          class="note-image"
          href={notePath(slide, row.page)}
          aria-label={
            row.page === null
              ? t.openCover(slide.title)
              : t.openPage(slide.title)
          }
        >
          <DeckCover
            name={slide.title}
            coverUrl={
              look.pageImage.kind === 'image' ? look.pageImage.url : null
            }
          />
        </a>
      )}
      <div class="note-details">
        <div class="note-main">
          {slide.kind === 'readable' && look.kind === 'open' ? (
            <StickyListNote
              id={row.id}
              title={slide.title}
              page={row.page}
              url={copyUrl(row, slide)}
              note={row.note}
              color={row.color}
              lang={lang}
            />
          ) : (
            <div class={row.note ? 'note-memo' : 'note-memo note-muted'}>
              {memo}
            </div>
          )}
          {showsDay(row, query) && (
            <time datetime={date.toISOString()}>
              {noteDate(lang, date.getTime(), now)}
            </time>
          )}
        </div>
        {query.arrange !== 'slide' && slide.kind !== 'readable' && (
          <span class="note-status">{t.gone}</span>
        )}
      </div>
      {slide.kind !== 'readable' && (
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
  const arrangement = arrangeNotes(visible, query.arrange)
  const choices = (['slide', 'newest', 'oldest', 'color'] as const).map(
    (arrange) => ({
      label: t.arrangements[arrange],
      checked: query.arrange === arrange,
      href: listPath({ ...query, arrange }),
    }),
  )
  // The room beside every frame is the widest day shown, so the frames share
  // one width and, with their days, reach the rule above (F48-AC85).
  const dayWidth = dayColumnWidth(
    visible
      .filter((row) => showsDay(row, query))
      .map((row) => noteDate(lang, row.createdAt * 1000, now)),
  )
  const noteRows = (notes: ListNote[]) => (
    <ul>{notes.map((row) => noteBody(row, lang, query, now))}</ul>
  )
  return (
    <div class="notes-list" data-day-width={dayWidth ?? undefined}>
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
            class={'note-chip note-' + (color ?? 'all')}
            href={listPath({ ...query, color })}
            aria-current={color === query.color ? 'true' : undefined}
          >
            {color &&
              (color === query.color ? (
                <span aria-hidden="true">✓</span>
              ) : (
                <span
                  aria-hidden="true"
                  class={'note-swatch community-mark-' + color}
                />
              ))}
            {color ? stickyText[lang].colors[color] : t.all}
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
      {arrangement.kind === 'slide'
        ? arrangement.groups.map(({ latest, notes }) => (
            <section class="note-group">
              {slideHeading(latest, lang)}
              {noteRows(notes)}
            </section>
          ))
        : arrangement.sections.map(({ notes }) => (
            <section class="note-group">
              <h2>
                {arrangement.kind === 'color' ? (
                  <>
                    <span
                      class={'note-swatch community-mark-' + notes[0].color}
                      aria-hidden="true"
                    />{' '}
                    {stickyText[lang].colors[notes[0].color]}
                  </>
                ) : (
                  noteDate(lang, notes[0].createdAt * 1000, now)
                )}
              </h2>
              {noteRows(notes)}
            </section>
          ))}
    </div>
  )
}
