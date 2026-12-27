/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { ActivityDays } from '@/components/ActivityDays'
import { ActivityHead } from '@/components/ActivityHead'
import { EmptyState } from '@/components/EmptyState'
import { NoteUndoToast } from '@/components/NoteUndoToast'
import { accountText } from '../site/account-text'
import type { Lang } from '../site/i18n'
import type { MoreDays } from './activity-client'
import { activityText } from './activity-text'
import { showsMemos } from './day-view'
import { activityPath, parseActivityQuery, type ActivityQuery } from './query'

export function activityLogin(lang: Lang) {
  const t = activityText[lang]
  const to = activityPath(parseActivityQuery({}))
  return (
    <>
      <h1>{t.title}</h1>
      <p>{t.signIn}</p>
      <a class="button-primary" href={routeOf('GET /login', { query: { to } })}>
        {accountText[lang].signIn}
      </a>
    </>
  )
}

/** Of somebody who did nothing yet: what this page is for, and a way to begin (F54-AC16). */
function nothingYet(lang: Lang) {
  const t = activityText[lang]
  return (
    <>
      <h1>{t.title}</h1>
      <EmptyState>
        <p>{t.empty}</p>
        <a class="button-secondary" href={routeOf('GET /')}>
          {t.browse}
        </a>
      </EmptyState>
    </>
  )
}

/** Where nothing is left of what one did (F54-AC11). */
function noneOfThem({ kind, words }: ActivityQuery, lang: Lang) {
  const t = activityText[lang]
  return (
    <p class="activity-none">
      {words ? t.noWords(words) : t.none[kind]}{' '}
      <a href={activityPath(parseActivityQuery({}))}>{t.clear}</a>
    </p>
  )
}

export function activityBody(
  {
    query,
    days,
    isEmpty,
  }: Readonly<{
    query: ActivityQuery
    days: MoreDays
    /** Whether there is nothing at all, whatever is asked for. */
    isEmpty: boolean
  }>,
  lang: Lang,
) {
  if (isEmpty) return nothingYet(lang)
  return (
    <div class="activity">
      <ActivityHead lang={lang} query={query} />
      {days.days.length ? (
        <ActivityDays
          lang={lang}
          query={query}
          first={days}
          memos={showsMemos(query)}
        >
          {noneOfThem(query, lang)}
        </ActivityDays>
      ) : (
        noneOfThem(query, lang)
      )}
      <NoteUndoToast lang={lang} />
    </div>
  )
}
