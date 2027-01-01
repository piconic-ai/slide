'use client'
import { routeOf } from '@/zero/shared'
import type { Child } from '../types'
import { FACE_SHOWN, faceSizes, faceSrcsetOf } from '../src/profile/face-size'
import {
  createMemo,
  createMutation,
  createSignal,
  http,
  onMount,
  onCleanup,
} from '@barefootjs/client'
import { mountNoteButton } from '../src/share/note-button-client'
import { mountCoverFallbacks } from '../src/site/cover-fallback-client'
import { mountDisclosureMenus } from '../src/site/disclosure-menus-client'
import type { Lang } from '../src/site/i18n'
import type { SessionView } from '../src/site/session-view'
import { accountText } from '../src/site/account-text'
import {
  accountLoginPath,
  forgetFace,
  knownAccount,
  mountAccountMenu,
  readSession,
} from '../src/site/account-menu-client'

/**
 * The way in, or the bell and the menu of who is signed in. A page comes with both, as it
 * is the same for everybody, and shows neither until this browser tells who it is: before
 * the page is drawn if it knows (known-account-client.ts), or else once the service says.
 */
export function AccountMenu(props: {
  lang: Lang
  path: string
  children?: Child
}) {
  const t = accountText[props.lang]
  const [view, setView] = createSignal<SessionView | null>(
    knownAccount() ?? null,
  )
  const [loginHref, setLoginHref] = createSignal(accountLoginPath(props.path))
  const member = createMemo(() => {
    const current = view()
    return current?.signedIn ? current : null
  })
  const who = createMemo(() =>
    view() ? (member() ? 'member' : 'guest') : undefined,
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
    const stopNote = mountNoteButton(document)
    const stopSession = mountAccountMenu(
      window,
      () => readSession(location.pathname),
      setView,
      endSession,
    )
    dispose = () => {
      stopCovers()
      stopMenus()
      stopNote()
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
      data-who={who()}
    >
      <a className="sign-in" href={loginHref()}>
        {t.signIn}
      </a>
      <a
        className="bell"
        href={routeOf('GET /notifications')}
        data-unread={t.unread}
        aria-label={
          member()?.unread
            ? t.unread.replace('{count}', String(member()?.unread))
            : t.notifications
        }
      >
        <span>
          <svg viewBox="0 0 26 26" aria-hidden="true">
            <path d="M6 18V11.5a7 7 0 0 1 14 0V18l2 1.5H4L6 18Zm5 4.6h4" />
          </svg>
          <span className="unread-dot" hidden={!member()?.unread}></span>
        </span>
      </a>
      <details className="menu" data-menu="">
        <summary
          className="avatar"
          title={member()?.login}
          aria-label={member() ? `${t.menu} (${member()?.login})` : t.menu}
        >
          <span data-letter={member()?.login.slice(0, 1)}>
            <img
              src={member()?.avatarUrl ?? undefined}
              srcset={faceSrcsetOf(member()?.avatarUrl)}
              sizes={faceSizes(FACE_SHOWN.header)}
              alt=""
              referrerpolicy="no-referrer"
              onError={(event: Event) => {
                const picture = event.currentTarget as HTMLImageElement
                forgetFace(picture.getAttribute('src'))
                picture.removeAttribute('srcset')
                picture.removeAttribute('src')
              }}
            />
          </span>
        </summary>
        <div className="menu-items">
          <a
            href={member()?.handle ? `/@${member()?.handle}` : undefined}
            hidden={!member()?.handle}
          >
            {t.profile}
          </a>
          <a href={routeOf('GET /my/slides')}>{t.decks}</a>
          <a href={routeOf('GET /my/communities')}>{t.communities}</a>
          <a href={routeOf('GET /my/activity')}>{t.activity}</a>
          <div className="menu-tail">
            <a href={routeOf('GET /settings')}>{t.settings}</a>
            {props.children}
          </div>
        </div>
      </details>
    </span>
  )
}
