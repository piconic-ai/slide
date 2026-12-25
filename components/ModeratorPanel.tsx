'use client'
import { Button } from './ui/button'
import { routeOf } from '@/zero/shared'

import {
  createMutation,
  createQuery,
  createSignal,
  http,
  HttpError,
} from '@barefootjs/client'
import { AccountPicker } from './AccountPicker'
import {
  moderatorText,
  noticeSchema,
  type ModeratorNotice,
} from '../src/communities/moderator-text'
import type { Moderator } from '../src/communities/moderator-store'
import type { Lang } from '../src/site/i18n'

interface ModeratorPanelProps {
  communityId: string
  initial: readonly Moderator[]
  notice?: ModeratorNotice
  lang: Lang
}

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
  const [message, setMessage] = createSignal(
    props.notice ? t.notices[props.notice] : '',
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
          const parsed = noticeSchema.safeParse(error.body.notice)
          if (parsed.success) return { notice: parsed.data }
        }
        throw error
      })
      await refresh()
      setMessage(t.notices[result.notice])
    } catch {
      setMessage(t.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      className="panel community-admins"
      onSubmit={submit}
      aria-labelledby="community-moderators"
    >
      <h2 id="community-moderators">{t.title}</h2>
      <p className="field-note">{t.scope}</p>
      <p role="status">{message()}</p>
      <form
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
      <h3>{t.roster}</h3>
      {roster().length ? (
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
      ) : (
        <p className="field-note">{t.empty}</p>
      )}
    </section>
  )
}
