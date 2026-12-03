import { Hono } from 'hono'
import { raw } from 'hono/html'
import { jsxRenderer } from 'hono/jsx-renderer'
import { BfScripts } from '@barefootjs/hono/scripts'
import { HomeTabs } from '@/components/HomeTabs'
import { siteFooter } from './footer'
import { serviceHeader } from './service-header'
import { HOME_ASSET_PATHS, HOME_TABS_START, HOME_TABS_END } from './home-assets'
import { HomeDropFrame } from './home-drop-frame'
import { homeText } from './home-text'
import { href as stylesheet } from '../../dist/service-css.json'
import { loginPrompt } from './login-prompt'
import { LANGS, type Lang } from './i18n'
import { pageScripts } from './shell'
import { SERVICE_NAME } from './service'

// Only the path matters: the switcher links back to the top page.
const topUrl = new URL('/', 'https://slide.invalid')

/**
 * The top page explains nothing: it begins with the place to drop slides,
 * and what dropping does says what the service is for. Under it, one row of
 * tabs holds the lists: every public slide, and the slides of the people and
 * communities the visitor follows (F44-AC1).
 */
const homePage = (lang: Lang) => (
  <html lang={lang}>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{`${homeText[lang].title} - ${SERVICE_NAME}`}</title>
    <link rel="stylesheet" href={stylesheet} data-service-stylesheet="" />
    {pageScripts}
    {/* Without scripts only the initial public cards are interactive. */}
    <noscript>
      <style>{'.home-tab-row, .timeline-loading { display: none; }'}</style>
    </noscript>
    <body>
      {serviceHeader(lang)}
      {/* The follow buttons of the carousels open these for a visitor who is
          not signed in; they stay inert until /share.js opens a copy. */}
      {raw(String(loginPrompt('follow', 'top', lang)))}
      {raw(String(loginPrompt('follow-community', 'top', lang)))}
      <main bf-region="page">
        <div className="page page-wide home" data-member="no">
          <HomeDropFrame lang={lang} />
          {raw(HOME_TABS_START)}
          <HomeTabs lang={lang} />
          {raw(HOME_TABS_END)}
        </div>
      </main>
      {siteFooter(lang, topUrl)}
      <BfScripts />
    </body>
  </html>
)

/**
 * Build one shell per language. The Worker replaces its timeline slot
 * using the same components and their compiled script manifest.
 */
export const homeSite = new Hono().use(
  jsxRenderer(({ children }) => <>{children}</>, { docType: true }),
)
for (const lang of LANGS)
  homeSite.get(HOME_ASSET_PATHS[lang], (c) => c.render(homePage(lang)))
