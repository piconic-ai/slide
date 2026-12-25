import { routeOf } from '@/zero/shared'
import { raw } from 'hono/html'
import type { Child } from '../types'
import type { Lang } from '../src/site/i18n'
import { accountText } from '../src/site/account-text'
import { SERVICE_NAME } from '../src/site/service'
import { WORDMARK_SVG } from '../src/site/wordmark.generated'

import { SIGN_IN_PATH } from '../src/site/header'
import { UPLOAD_MARK } from '../src/site/upload-mark'

/** Previously served document shells use the data attributes with their account script. */
export function SiteHeader(props: {
  lang: Lang
  account?: 'shown' | 'none'
  /** The way to /upload, which its own page and the viewer do without. */
  upload?: 'shown' | 'none'
  children?: Child
}) {
  const t = accountText[props.lang]
  const wordmark = raw(WORDMARK_SVG)
  const brand = SERVICE_NAME + ' α'
  return (
    <header className="site-header">
      <a className="brand" href={routeOf('GET /')} aria-label={brand}>
        {wordmark}
      </a>
      {props.account !== 'none' && props.upload !== 'none' && (
        <a className="button-primary to-upload" href={routeOf('GET /upload')}>
          <svg viewBox="0 0 28 28" aria-hidden="true">
            <path d={UPLOAD_MARK} />
          </svg>
          <span>{t.upload}</span>
        </a>
      )}
      {props.account !== 'none' && (
        <>
          {props.children ?? (
            <span
              className="account"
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
