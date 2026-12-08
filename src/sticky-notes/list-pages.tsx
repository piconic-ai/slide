/** @jsxImportSource hono/jsx */
import { dayFormats } from '../share/dates'
import type { Lang } from '../site/i18n'
import { accountText } from '../site/account-text'
import {
  groupNotes,
  listPath,
  NOTES_PATH,
  notePath,
  type ListNote,
} from './list'
import { STICKY_COLORS, type StickyColor } from './note-rules'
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
        href={'/login?to=' + encodeURIComponent(NOTES_PATH)}
      >
        {accountText[lang].signIn}
      </a>
    </>
  )
}

function colorLabel(color: StickyColor, lang: Lang) {
  return (
    <>
      <span
        aria-hidden="true"
        class={'note-swatch community-mark-' + color}
      ></span>
      {stickyText[lang].colors[color]}
    </>
  )
}

function noteBody(row: ListNote, lang: Lang, color: StickyColor | null) {
  const t = listText[lang]
  const memo = row.note || t.noMemo
  const date = new Date(row.createdAt * 1000)
  const details = (
    <div class="note-details">
      {row.slide.kind !== 'hidden' && (
        <>
          <span
            class={'note-edge community-mark-' + row.color}
            aria-hidden="true"
          />
          <div class="note-meta">
            <span>
              {t.page(row.page)} · {stickyText[lang].colors[row.color]}
            </span>
            <time datetime={date.toISOString()}>
              {dayFormats[lang].format(date)}
            </time>
          </div>
        </>
      )}
      <div class={row.note ? 'note-memo' : 'note-memo note-muted'}>{memo}</div>
    </div>
  )
  if (row.slide.kind === 'readable')
    return (
      <a class="note-entry" href={notePath(row.slide, row.page)}>
        {details}
      </a>
    )
  return (
    <div class="note-entry">
      {details}
      <form
        method="post"
        action={
          '/my/sticky-notes/' +
          encodeURIComponent(row.id) +
          '/remove' +
          (color ? '?color=' + color : '')
        }
      >
        <button
          class="button-secondary"
          type="submit"
          aria-label={t.remove + ': ' + [...memo].slice(0, 32).join('')}
        >
          {t.remove}
        </button>
      </form>
    </div>
  )
}

export function listBody(
  rows: ListNote[],
  color: StickyColor | null,
  lang: Lang,
) {
  const t = listText[lang]
  const groups = groupNotes(rows, color)
  const count = groups.reduce((sum, group) => sum + group.notes.length, 0)
  return (
    <div class="notes-list">
      <div class="notes-heading">
        <h1>{t.title}</h1>
        <span class="note-muted">{t.count(count)}</span>
      </div>
      {rows.length === 0 ? (
        <div class="empty-state">
          <p>{t.empty}</p>
          <a class="button-secondary" href="/">
            {t.browse}
          </a>
        </div>
      ) : (
        <>
          <nav class="note-filters" aria-label={stickyText[lang].palette}>
            {[null, ...STICKY_COLORS].map((value) => (
              <a
                class="button-secondary"
                href={listPath(value)}
                aria-current={value === color ? 'true' : undefined}
              >
                {value ? colorLabel(value, lang) : t.all}
              </a>
            ))}
          </nav>
          {groups.length === 0 && <p>{t.noMatch}</p>}
          {groups.map(({ latest, notes }) => (
            <section class="note-group">
              <header class="note-group-heading">
                {latest.slide.kind === 'hidden' ? (
                  <h2 class="note-status">{t.gone}</h2>
                ) : (
                  <>
                    <h2>{latest.slide.title}</h2>
                    {latest.slide.author !== '' && (
                      <span class="note-muted">
                        {'deckId' in latest ? '@' : ''}
                        {latest.slide.author}
                      </span>
                    )}
                    {latest.slide.kind === 'gone' && (
                      <span class="note-status">{t.gone}</span>
                    )}
                  </>
                )}
              </header>
              <ul>
                {notes.map((row) => (
                  <li>{noteBody(row, lang, color)}</li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  )
}
