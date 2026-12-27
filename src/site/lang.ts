import { routeOf } from '@/zero/shared'
import { parseExternalSharePath } from '../external-slides/share-path'
import { isSharePath } from '../share/path'
import type { Context, MiddlewareHandler } from 'hono'
import { setCookie } from 'hono/cookie'
import { languageDetector } from 'hono/language'
import {
  DEFAULT_LANG,
  isLang,
  LANG_COOKIE,
  langOfTag,
  LANG_PARAM,
  LANGS,
  type Lang,
} from './i18n'
import { isHtml } from './no-transform'
import { withVary } from './vary'

/**
 * Picks the screen language from `?lang=`, then the cookie, then
 * Accept-Language. An unsupported value is skipped, so the next source
 * decides; with none left the page is Japanese. Detection writes no cookie:
 * a public page answers without Set-Cookie unless the reader switched.
 */
const detectAnywhere = languageDetector({
  supportedLanguages: [...LANGS],
  fallbackLanguage: DEFAULT_LANG,
  order: ['querystring', 'cookie', 'header'],
  lookupQueryString: LANG_PARAM,
  lookupCookie: LANG_COOKIE,
  caches: false,
})

/**
 * Whether the whole query belongs to another site's address: under `/link/` or the external document viewer
 * the path and query name a link, so `lang` there is the link's own
 * (F45-AC33). `/link` itself, where the header's switch lands, is not one.
 */
export const isQueryOfALink = (c: Context) =>
  c.req.path.startsWith(routeOf('GET /link') + '/') ||
  c.req.path.startsWith(routeOf('GET /view') + '/') ||
  (isSharePath(c.req.path) &&
    parseExternalSharePath(c.req.path, new URL(c.req.url).search) !== null)

const detectUnderLink = languageDetector({
  supportedLanguages: [...LANGS],
  fallbackLanguage: DEFAULT_LANG,
  order: ['cookie', 'header'],
  lookupCookie: LANG_COOKIE,
  caches: false,
})

const detect: MiddlewareHandler = (c, next) =>
  (isQueryOfALink(c) ? detectUnderLink : detectAnywhere)(c, next)

/**
 * Keeps an explicit switch. Lax, not Strict, so the choice also applies when
 * a link from another site opens a shared deck.
 */
const remember: MiddlewareHandler = async (c, next) => {
  await next()
  if (isQueryOfALink(c)) return
  // The same match the detector made, so `?lang=EN` is kept as `en`.
  const chosen = langOfTag(c.req.query(LANG_PARAM))
  if (chosen)
    setCookie(c, LANG_COOKIE, chosen, {
      path: '/',
      sameSite: 'Lax',
      secure: true,
      httpOnly: true,
      maxAge: 60 * 60 * 24 * 365,
    })
}

/**
 * Pages are worded by language, so a cache must not hand one reader's page
 * to another. A 304 gets the same header, which caches copy into the page.
 */
const vary: MiddlewareHandler = async (c, next) => {
  await next()
  if (c.res.status === 304 || isHtml(c.res.headers.get('Content-Type')))
    c.res.headers.set(
      'Vary',
      withVary(c.res.headers.get('Vary'), ['Accept-Language', 'Cookie']),
    )
}

export const langMiddleware = [detect, remember, vary] as const

/**
 * The language on a deployment's origin, which has no language cookie of
 * its own: `?lang=` on the author's launch, else Accept-Language. It only
 * words the service's own notices there, never the author's files.
 */
export const contentLangDetector = languageDetector({
  supportedLanguages: [...LANGS],
  fallbackLanguage: DEFAULT_LANG,
  order: ['querystring', 'header'],
  lookupQueryString: LANG_PARAM,
  caches: false,
})

/** The language detected for this request. */
export const langOf = (c: Context): Lang => {
  const lang = c.get('language')
  return isLang(lang) ? lang : DEFAULT_LANG
}
