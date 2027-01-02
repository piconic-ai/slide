import { routeOf } from '@/zero/shared'
import { Hono } from 'hono'
import { defineHandler } from 'hono/handler'
import { raw } from 'hono/html'
import { jsxRenderer } from 'hono/jsx-renderer'
import { BfScripts } from '@barefootjs/hono/scripts'
import { HomeDrop } from '@/components/HomeDrop'
import { SiteFooter } from '@/components/SiteFooter'
import { serviceHeader } from './service-header'
import { homeContent, type HomeContent } from './home-content'
import {
  HOME_ASSET_PATHS,
  HOME_CONTENT_START,
  HOME_CONTENT_END,
} from './home-assets'
import { dropText } from '../drops/text'
import { href as stylesheet } from '../../dist/service-css.json'
import { loginPrompt } from './login-prompt'
import { LANGS, type Lang } from './i18n'
import { NameFaces } from './name-faces'
import { knownAccountScript } from './known-account'
import { PageScripts } from './page-scripts'
import { SiteIcons } from './site-icons'
import { SERVICE_NAME } from './service'

// Only the path matters: the switcher links back to the top page.
const topUrl = new URL(routeOf('GET /'), 'https://slide.invalid')

/**
 * What stands in the shell where the Worker puts the real content: one of each
 * part, since the page asks for the scripts of the parts it was built with.
 */
const ONE_OF_EACH: HomeContent = {
  posters: [],
  next: { at: 0, key: '-' },
  slides: [
    {
      name: '-',
      href: '/',
      speaker: null,
      event: null,
      author: { initial: '-', avatarUrl: null },
      authorName: '-',
      authorHref: '/',
      handle: '-',
      slug: '-',
      publishedAt: '1970-01-01T00:00:00.000Z',
      cover: null,
      ownCover: false,
      colours: 'lemon-soda',
      previewPages: [],
    },
  ],
  moreSlides: true,
  kept: null,
  people: [
    {
      handle: '-',
      name: '-',
      href: '/',
      avatarUrl: null,
      initial: '-',
      followsYou: false,
      following: false,
    },
  ],
  communities: [],
  signedIn: true,
  translationCaps: { maxSentences: 1, maxSentenceChars: 1, maxTotalChars: 1 },
  translatedImages: true,
}

/**
 * The top page is the gatherings and their slides (F44-AC62); it says nothing of
 * itself. A file can be dropped anywhere on it (F22-AC60).
 */
const homePage = (lang: Lang) => (
  <html lang={lang}>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{SERVICE_NAME}</title>
    <meta property="og:type" content="website" />
    <meta property="og:title" content={SERVICE_NAME} />
    <meta property="og:url" content={`https://${SERVICE_NAME}/`} />
    <meta
      property="og:image"
      content={`https://${SERVICE_NAME}/share-image.png`}
    />
    <meta name="twitter:card" content="summary_large_image" />
    <SiteIcons />
    {knownAccountScript()}
    <NameFaces />
    <link rel="stylesheet" href={stylesheet} data-service-stylesheet="" />
    <PageScripts />
    <body>
      {serviceHeader(lang, topUrl, { translates: true })}
      <main bf-region="page">
        {loginPrompt('follow', 'top', lang)}
        {loginPrompt('follow-community', 'top', lang)}
        <div className="page page-wide home">
          <h1 className="visually-hidden">{SERVICE_NAME}</h1>
          <HomeDrop release={dropText(lang).release} />
          {raw(HOME_CONTENT_START)}
          {homeContent(lang, ONE_OF_EACH)}
          {raw(HOME_CONTENT_END)}
        </div>
      </main>
      <SiteFooter lang={lang} />
      <BfScripts />
    </body>
  </html>
)

/**
 * Build one shell per language. The Worker puts the content in its place
 * with the same parts (src/site/home-initial-page.tsx).
 */
export const homeSite = new Hono().use(
  jsxRenderer(({ children }) => <>{children}</>, { docType: true }),
)
for (const lang of LANGS)
  homeSite.get(
    HOME_ASSET_PATHS[lang],
    defineHandler((c) => c.render(homePage(lang))),
  )
