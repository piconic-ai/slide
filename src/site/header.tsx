/** @jsxImportSource hono/jsx */
import { raw } from 'hono/html'
import type { Child } from 'hono/jsx'
import type { Lang } from './i18n'
import { accountText } from './account-text'
import { SERVICE_NAME } from './service'
import { WORDMARK_SVG } from './wordmark.generated'

export const SIGN_IN_PATH = '/login'

/** Previously served document shells use the data attributes with their account script. */
export function siteHeader(
  lang: Lang,
  account: 'shown' | 'none' = 'shown',
  interactive?: Child,
) {
  const t = accountText[lang]
  return (
    <header class="site-header">
      <a class="brand" href="/" aria-label={SERVICE_NAME + ' α'}>
        {raw(WORDMARK_SVG)}
      </a>
      {account === 'shown' && (
        <>
          {interactive ?? (
            <span
              class="account"
              data-account=""
              data-sign-in={t.signIn}
              data-decks={t.decks}
              data-communities={t.communities}
              data-notifications={t.notifications}
              data-unread={t.unread}
              data-menu={t.menu}
              data-profile={t.profile}
              data-settings={t.settings}
              data-logout={t.logout}
            ></span>
          )}
          <noscript>
            <a href={SIGN_IN_PATH}>{t.signIn}</a>
          </noscript>
        </>
      )}
    </header>
  )
}
