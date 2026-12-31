import { routeOf } from '@/zero/shared'
import { raw } from 'hono/html'
import type { Child } from '../types'
import type { Lang } from '../src/site/i18n'
import { accountText } from '../src/site/account-text'
import { SERVICE_NAME } from '../src/site/service'
import { LOGO_SVG } from '../src/site/logo'

import { SIGN_IN_PATH } from '../src/site/header'
import { UPLOAD_MARK } from '../src/site/upload-mark'
import { LanguageMenu } from './LanguageMenu'

/** What every page begins with. Its child is the account, at the right end. */
export function SiteHeader(props: {
  lang: Lang
  /** The page as the reader has it, for the way to it in another language. */
  url: URL
  /** Whether the router brings the next page. */
  routed?: boolean
  account?: 'shown' | 'none'
  /** The way to /upload, which its own page and the viewer do without. */
  upload?: 'shown' | 'none'
  /** The way back to the words that the page came from, where it may be translated. */
  words?: Child
  children?: Child
}) {
  const t = accountText[props.lang]
  const logo = raw(LOGO_SVG)
  return (
    <header className="site-header">
      <div className="brand-room">
        <a className="brand" href={routeOf('GET /')} aria-label={SERVICE_NAME}>
          {logo}
        </a>
      </div>
      {/* The router looks for the same regions on every page. */}
      <div
        className="words"
        bf-region={props.routed === false ? undefined : 'words'}
      >
        {props.words}
      </div>
      <LanguageMenu lang={props.lang} url={props.url} routed={props.routed} />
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
          {props.children}
          <noscript>
            <a href={SIGN_IN_PATH}>{t.signIn}</a>
          </noscript>
        </>
      )}
    </header>
  )
}
