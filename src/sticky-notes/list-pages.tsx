/** @jsxImportSource hono/jsx */
import { dayFormats } from '../share/dates'
import type { Lang } from '../site/i18n'
import { accountText } from '../site/account-text'
import { groupNotes, listPath, notePath, type ListNote } from './list'
import { STICKY_COLORS, type StickyColor } from './note-rules'
import { listText } from './list-text'
import { stickyText } from './viewer-text'

export function notesLogin(lang: Lang) {
  const t = listText[lang]
  return (
    <>
      <h1>{t.title}</h1>
      <p>{t.signIn}</p>
      <a class="button-primary" href="/login?to=%2Fsticky-notes">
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
  const memo = <span class="note-memo">{row.note}</span>
  const details =
    row.slide.kind === 'hidden' ? (
      memo
    ) : (
      <>
        <span>
          {t.page(row.page)} · {colorLabel(row.color, lang)}
        </span>
        {memo}
        <time datetime={new Date(row.createdAt * 1000).toISOString()}>
          {dayFormats[lang].format(new Date(row.createdAt * 1000))}
        </time>
      </>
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
          '/sticky-notes/' +
          encodeURIComponent(row.id) +
          '/remove' +
          (color ? '?color=' + color : '')
        }
      >
        <button
          class="button-secondary"
          type="submit"
          aria-label={t.remove + ': ' + [...row.note].slice(0, 32).join('')}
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
  return (
    <div class="notes-list">
      <h1>{t.title}</h1>
      {rows.length === 0 ? (
        <p>{t.empty}</p>
      ) : (
        <>
          <nav class="note-filters" aria-label={stickyText[lang].palette}>
            {[null, ...STICKY_COLORS].map((value) => (
              <a
                href={listPath(value)}
                aria-current={value === color ? 'true' : undefined}
              >
                {value ? colorLabel(value, lang) : t.all}
              </a>
            ))}
          </nav>
          {groups.length === 0 && <p>{t.noMatch}</p>}
          {groups.map(({ latest, notes }) => (
            <section>
              <h2>
                {latest.slide.kind === 'hidden' ? t.gone : latest.slide.title}
              </h2>
              {latest.slide.kind !== 'hidden' && latest.slide.author !== '' && (
                <p>
                  {'deckId' in latest ? '@' : ''}
                  {latest.slide.author}
                </p>
              )}
              {latest.slide.kind === 'gone' && <p>{t.gone}</p>}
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
