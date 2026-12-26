import { routeOf } from '@/zero/shared'

/**
 * Bumped whenever the image taken of the same deployment would change, so
 * old cache entries are never read again.
 */
export const COVER_SHOT_REVISION = 'v2'

/**
 * The same for the image of one page. Pages have a revision of their own,
 * so changing how a page is taken leaves every cover in the cache.
 */
export const PAGE_SHOT_REVISION = 'p2'

/** The last page taken as an image; later pages show the cover. */
export const MAX_SHOT_PAGE = 200

/**
 * How many pages of one deployment the browser is started for in a minute,
 * whoever asks: the limit of PAGE_SHOT_RATE_LIMITER in cloudflare.config.ts. A
 * deployment has 200 page images, each with its own minute of remembering a
 * failure, so without it a deck that never settles could hold 200 browsers
 * a minute.
 */
export const PAGE_SHOTS_PER_MINUTE = 6

/** The key a deployment's new page images are counted under. */
export const pageShotBudgetKey = (deploymentId: string) =>
  `page-shots:${deploymentId}`

/** What one image shows: a deployment's first slide, or one of its pages. */
export type ShotTarget =
  | Readonly<{ kind: 'cover'; deploymentId: string }>
  | Readonly<{ kind: 'page'; deploymentId: string; page: number }>

const INTERNAL_HOST = 'https://cover-shots.internal'

/** The management path of a deployment's generated cover. */
export const coverShotPath = (deploymentId: string) =>
  routeOf('GET /covers/:file', { params: { file: `${deploymentId}.jpg` } })

/** The management path of the image of one page of a deployment. */
export const pageShotPath = (deploymentId: string, page: number) =>
  routeOf('GET /covers/:deployment/:file', {
    params: { deployment: deploymentId, file: `${page}.jpg` },
  })

/** The pages a card shows while a mouse moves over it (F44-AC27). */
export const previewPages = (deploymentId: string) =>
  [1, 2, 3].map((page) => pageShotPath(deploymentId, page))

/** A deployment's ID. The top page reads the paths of covers too, without zod. */
const DEPLOYMENT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const isDeploymentId = (value: string | undefined): value is string =>
  value !== undefined && DEPLOYMENT_ID.test(value)

/** A page that may be taken, as a path spells it: 1 to MAX_SHOT_PAGE. */
function parseShotPage(segment: string | undefined): number | null {
  if (segment === undefined || !/^[1-9][0-9]{0,2}$/.test(segment)) return null
  const page = Number(segment)
  return page <= MAX_SHOT_PAGE ? page : null
}

/** The cover a cover path's last segment names, or null. */
export function parseCoverFile(file: string): ShotTarget | null {
  const id = /^(.+)\.jpg$/.exec(file)?.[1]
  return isDeploymentId(id) ? { kind: 'cover', deploymentId: id } : null
}

/** The page the last two segments of a page image's path name, or null. */
export function parsePageFile(
  deployment: string,
  file: string,
): ShotTarget | null {
  const page = parseShotPage(/^(.+)\.jpg$/.exec(file)?.[1])
  return isDeploymentId(deployment) && page !== null
    ? { kind: 'page', deploymentId: deployment, page }
    : null
}

/**
 * The internal URL of an image. Its path is the cache key. A deployment's
 * files never change, so neither do its cover and the images of its pages.
 */
export function shotUrl(target: ShotTarget): string {
  switch (target.kind) {
    case 'cover':
      return `${INTERNAL_HOST}/${COVER_SHOT_REVISION}/${target.deploymentId}`
    case 'page':
      return `${INTERNAL_HOST}/${PAGE_SHOT_REVISION}/${target.deploymentId}/${target.page}`
  }
}

/** Names the image taken, for a reader's revalidation. */
export function shotTag(target: ShotTarget): string {
  switch (target.kind) {
    case 'cover':
      return `cover-${COVER_SHOT_REVISION}-${target.deploymentId}`
    case 'page':
      return `page-${PAGE_SHOT_REVISION}-${target.deploymentId}-${target.page}`
  }
}

/** What an internal URL names, or null for any other URL. */
export function parseShotUrl(url: string): ShotTarget | null {
  const { origin, pathname, search } = new URL(url)
  if (origin !== INTERNAL_HOST || search) return null
  const [revision, id, page, ...rest] = pathname.slice(1).split('/')
  if (!isDeploymentId(id) || rest.length) return null
  if (revision === COVER_SHOT_REVISION && page === undefined)
    return { kind: 'cover', deploymentId: id }
  const number = revision === PAGE_SHOT_REVISION ? parseShotPage(page) : null
  return number === null
    ? null
    : { kind: 'page', deploymentId: id, page: number }
}

/**
 * The address the browser opens under a deployment's origin. Decks that
 * page by number read it from the fragment, as the viewer hands it to them.
 */
export function shotLocation(target: ShotTarget): string {
  switch (target.kind) {
    case 'cover':
      return '/'
    case 'page':
      return `/#${target.page}`
  }
}

/**
 * How a slide is taken: a 16:9 screen as large as link previews show, once
 * the deck has loaded and its requests have settled. A deck that never
 * settles is refused instead of holding a browser.
 */
export const shotOptions = (deckUrl: string) =>
  ({
    url: deckUrl,
    viewport: { width: 1280, height: 720 },
    gotoOptions: { waitUntil: 'networkidle2', timeout: 15000 },
    screenshotOptions: { type: 'jpeg', quality: 85 },
  }) as const

/** What nothing may keep: the request named no deployment, or it is not public. */
export const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const

/**
 * How long the browser may work on one image, from opening the page to the
 * picture: the 15 seconds the page may take to settle, a few more to
 * draw it, and the wait before a flat frame is taken once more. A deck that
 * never answers the browser (a dialog, a loop that never yields) is then
 * given up on and its browser closed, instead of held until puppeteer's own
 * limit of minutes.
 */
export const SHOT_DEADLINE_MS = 25000

/**
 * A frame of one flat colour, as when the picture is taken before the deck
 * has painted. A 1280x720 JPEG at the shot's quality is 6158 or 6159 bytes
 * whatever the colour (measured in Chromium for black, white and off-white),
 * and one dot of text makes it 6201. A slide with a few words is above that:
 * "Fin" at 48px is 7020 bytes and "Q&A" at 32px is 7585. So the limit sits
 * just above the flat size, and a sparse slide is never taken for a blank one.
 */
export const FLAT_SHOT_BYTES = 6180

/** The wait before a flat frame is taken again. */
export const FLAT_SHOT_RETRY_MS = 2000

/** Whether a picture of this size shows no more than one flat colour. */
export const isFlatShot = (byteLength: number) => byteLength < FLAT_SHOT_BYTES

/** How long closing the browser may take before it is left to expire. */
export const CLOSE_DEADLINE_MS = 5000

/**
 * The browser could not be opened: the account's limit on new browsers was
 * reached, or the service failed. It says nothing about the deployment, so
 * nothing remembers it: the next request tries again, a few seconds later.
 */
export const BROWSER_BUSY_HEADERS = {
  'Cache-Control': 'no-store',
  'Retry-After': '5',
} as const

/**
 * A page refused for its deployment's budget was not tried, so nothing
 * remembers it: it is taken once the budget allows.
 */
export const OVER_BUDGET_HEADERS = NO_STORE_HEADERS

/**
 * A shot that failed is not taken again for a minute, so a deck that never
 * settles, or a browser over its budget, costs one attempt per minute
 * however often its cover is asked for.
 */
export const FAILED_SHOT_HEADERS = {
  'Cache-Control': 'public, max-age=60',
} as const

/**
 * A deployment's files never change, so an image taken of it may be kept
 * for good, under a tag that purges it together with the deployment.
 */
export const shotHeaders = (deploymentId: string) =>
  ({
    'Content-Type': 'image/jpeg',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Cache-Tag': `deployment-${deploymentId}`,
  }) as const

/** A request the browser is about to send while it draws a shot. */
export type ShotRequest = Readonly<{
  url: string
  method: string
  preflightFor: string | null
  navigation: boolean
  mainFrame: boolean
}>

function effectiveMethod(request: ShotRequest) {
  const method = request.method.toUpperCase()
  return method === 'OPTIONS' ? request.preflightFor?.toUpperCase() : method
}

/**
 * Whether the browser may send a request while it draws a shot (F05-AC25).
 * Decks load scripts, fonts and images from anywhere, so a GET or HEAD goes
 * out, and so does its CORS preflight. Refused are other methods, the page
 * itself leaving the deck's origin, and literal or loopback addresses other
 * than the deck's own: no picture needs them.
 */
export function shotRequestAllowed(
  request: ShotRequest,
  deckOrigin: string,
): boolean {
  const method = effectiveMethod(request)
  if (method !== 'GET' && method !== 'HEAD') return false
  let url: URL
  try {
    url = new URL(request.url)
  } catch {
    return false
  }
  if (request.navigation && request.mainFrame && url.origin !== deckOrigin)
    return false
  if (url.protocol === 'data:' || url.protocol === 'blob:') return true
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.origin === deckOrigin) return true
  const host = url.hostname.replace(/\.$/, '')
  return !(
    /^(?:\d+\.){3}\d+$/.test(host) ||
    host.startsWith('[') ||
    /(?:^|\.)localhost$/.test(host)
  )
}
