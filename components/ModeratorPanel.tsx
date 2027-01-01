'use client'
import { Button } from './ui/button'
import { Notice } from './Notice'
import { routeOf } from '@/zero/shared'

import {
  createMemo,
  createMutation,
  createQuery,
  createSignal,
  http,
  HttpError,
} from '@barefootjs/client'
import { AccountPicker } from './AccountPicker'
import {
  isDone,
  moderatorText,
  moderatorNoticeOf,
  type ModeratorNotice,
} from '../src/communities/moderator-text'
import type { Moderator } from '../src/communities/moderator-store'
import { ONE_OPEN } from '../src/decks/one-open'
import type { Lang } from '../src/site/i18n'

interface ModeratorPanelProps {
  communityId: string
  initial: readonly Moderator[]
  notice?: ModeratorNotice
  /** Whether its line is open when the page is drawn. */
  open: boolean
  lang: Lang
}

/**
 * The line of a community's editing page for its moderators (F30-AC105): it names them,
 * and opens into a row for each, and the search for one more. Both change it in place.
 */
export function ModeratorPanel(props: ModeratorPanelProps) {
  const t = moderatorText[props.lang]
  const [roster, refresh] = createQuery(
    () =>
      http.get<readonly Moderator[]>(
        routeOf('GET /communities/:id/moderators', {
          params: { id: props.communityId },
        }),
      ),
    { initial: props.initial },
  )
  const [told, setTold] = createSignal<ModeratorNotice | 'failed' | undefined>(
    props.notice,
  )
  const message = createMemo(() => {
    const notice = told()
    if (!notice) return ''
    return notice === 'failed' ? t.failed : t.notices[notice]
  })
  const tone = createMemo(() => {
    const notice = told()
    return notice !== 'failed' && isDone(notice) ? 'success' : 'danger'
  })
  const names = createMemo(() =>
    roster()
      .map((person) => person.name ?? '@' + person.handle)
      .join(props.lang === 'ja' ? '、' : ', '),
  )
  const [busy, setBusy] = createSignal(false)
  let form: HTMLFormElement
  const [, write] = createMutation(() =>
    http.post<{ notice: ModeratorNotice }>(form.action, new FormData(form), {
      headers: { Accept: 'application/json' },
    }),
  )

  const submit = async (event: SubmitEvent) => {
    if (!(event.target instanceof HTMLFormElement)) return
    event.preventDefault()
    if (busy()) return
    form = event.target
    setBusy(true)
    try {
      const result = await write().catch((error: unknown) => {
        if (
          error instanceof HttpError &&
          error.status === 409 &&
          typeof error.body === 'object' &&
          error.body &&
          'notice' in error.body
        ) {
          const notice = moderatorNoticeOf(error.body.notice)
          if (notice) return { notice }
        }
        throw error
      })
      await refresh()
      setTold(result.notice)
    } catch {
      setTold('failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <details
      className="edit-item"
      id="moderators"
      open={props.open}
      onSubmit={submit}
      {...ONE_OPEN}
    >
      <summary>
        <h2 className="edit-item-name">{t.title}</h2>
        <div className="edit-item-value">
          <span data-none={names() ? undefined : ''}>{names() || t.none}</span>
        </div>
      </summary>
      <div className="edit-item-body">
        <div role="status">
          {message() ? <Notice tone={tone()}>{message()}</Notice> : null}
        </div>
        <div className="edit-item-note">
          <p className="field-note">{t.scope}</p>
        </div>
        <ul className="people-list">
          {roster().map((person) => (
            <li key={person.userId} className="community-admin">
              <div className="community-admin-line">
                <a href={'/@' + person.handle}>
                  {person.name ?? '@' + person.handle}
                  {person.name ? (
                    <span className="card-meta">@{person.handle}</span>
                  ) : null}
                </a>
                <details>
                  <summary className="button-secondary">{t.remove}</summary>
                  <p>{t.removeNote(person.handle)}</p>
                  <form
                    method="post"
                    action={routeOf(
                      'POST /communities/:id/moderators/:user/remove',
                      {
                        params: {
                          id: props.communityId,
                          user: String(person.userId),
                        },
                      },
                    )}
                  >
                    <Button variant="destructive" disabled={busy()}>
                      {t.confirm}
                    </Button>
                  </form>
                </details>
              </div>
            </li>
          ))}
        </ul>
        <form
          className="community-admin-add"
          method="post"
          action={routeOf('POST /communities/:id/moderators', {
            params: { id: props.communityId },
          })}
        >
          <AccountPicker
            id="moderator-account"
            label={t.handle}
            submitLabel={t.appoint}
            lang={props.lang}
            searchPath={routeOf('GET /communities/:id/moderators/accounts', {
              params: { id: props.communityId },
            })}
          />
        </form>
      </div>
    </details>
  )
}
