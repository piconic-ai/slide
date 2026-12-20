'use client'
import { routeOf } from '@/zero/shared'
import { FACE_SHOWN, faceSizes, faceSrcsetOf } from '../src/profile/face-size'
import {
  createMemo,
  createMutation,
  createQuery,
  createSignal,
  http,
  onMount,
  onCleanup,
} from '@barefootjs/client'
import { mountCoverFallbacks } from '../src/site/cover-fallback-client'
import { mountDisclosureMenus } from '../src/site/disclosure-menus-client'
import type { Lang } from '../src/site/i18n'
import type { SessionView } from '../src/site/session-view'
import { accountText } from '../src/site/account-text'
import {
  accountLoginPath,
  mountAccountMenu,
} from '../src/site/account-menu-client'

export function AccountMenu(props: { lang: Lang }) {
  const t = accountText[props.lang]
  const [view, setView] = createSignal<SessionView | null>(null)
  const [loginHref, setLoginHref] = createSignal(routeOf('GET /login'))
  const member = createMemo(() => {
    const current = view()
    return current?.signedIn ? current : null
  })
  const [, read] = createQuery(
    () =>
      http.get<unknown>(
        routeOf('GET /api/session'),
        {},
        { credentials: 'same-origin' },
      ),
    { initial: null, ttl: 0 },
  )
  // Asking for JSON makes the server answer 204 instead of the form's 303.
  const [, endSession] = createMutation(() =>
    http.post<undefined>(routeOf('POST /auth/logout'), new URLSearchParams(), {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    }),
  )
  let dispose: (() => void) | undefined
  onMount(() => {
    setLoginHref(accountLoginPath(location.pathname))
    const stopCovers = mountCoverFallbacks(document)
    const stopMenus = mountDisclosureMenus(document, window)
    const stopSession = mountAccountMenu(window, read, setView, endSession)
    dispose = () => {
      stopCovers()
      stopMenus()
      stopSession()
    }
  })
  onCleanup(() => dispose?.())
  return (
    <span
      className="account"
      data-account-menu=""
      data-service-menus=""
      data-cover-fallbacks=""
    >
      {view() && !member() && (
        <a className="sign-in" href={loginHref()}>
          {t.signIn}
        </a>
      )}
      {member() && (
        <>
          <a
            className="bell"
            href={routeOf('GET /notifications')}
            aria-label={
              member()?.unread
                ? t.unread.replace('{count}', String(member()?.unread))
                : t.notifications
            }
          >
            <span>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7" />
                <path d="M10 20a2 2 0 0 0 4 0" />
              </svg>
              {Boolean(member()?.unread) && (
                <span className="unread-dot"></span>
              )}
            </span>
          </a>
          <details className="menu" data-menu="">
            <summary
              className="avatar"
              title={member()?.login}
              aria-label={t.menu + ' (' + member()?.login + ')'}
              aria-expanded="false"
            >
              <span>
                {member()?.login.slice(0, 1)}
                {member()?.avatarUrl && (
                  <img
                    src={member()?.avatarUrl ?? undefined}
                    srcset={faceSrcsetOf(member()?.avatarUrl)}
                    sizes={faceSizes(FACE_SHOWN.header)}
                    alt=""
                    referrerpolicy="no-referrer"
                    onError={(event: Event) =>
                      (event.currentTarget as HTMLImageElement).remove()
                    }
                  />
                )}
              </span>
            </summary>
            <div className="menu-items">
              {member()?.handle && (
                <a href={'/@' + member()?.handle}>{t.profile}</a>
              )}
              <a href={routeOf('GET /my/slides')}>{t.decks}</a>
              <a href={routeOf('GET /my/communities')}>{t.communities}</a>
              <a href={routeOf('GET /my/sticky-notes')}>{t.notes}</a>
              <a href={routeOf('GET /settings')}>{t.settings}</a>
              <form method="post" action={routeOf('POST /auth/logout')}>
                <button type="submit">{t.logout}</button>
              </form>
            </div>
          </details>
        </>
      )}
    </span>
  )
}
