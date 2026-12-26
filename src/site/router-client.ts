// The client of every service page: moves between pages inside the frame.
// Built with the components (vite.config.ts) as /components/assets/router.js,
// loaded by PageScripts after /share.js. See docs/dev/f03-sharing.md,
// "画面の移り方".
import { startRouter, type RouterOptions } from '@barefootjs/router'
import { BF_HOST, BF_SCOPE } from '@barefootjs/shared'
import type { SESSION_HINT_KEY } from './account-menu-client'
import { moveName, noteName } from './heading-motion-client'
import { mountOpenSlides } from './open-slide-client'
import {
  arrive,
  expectPage,
  goBack,
  goOn,
  isOnScreen,
  isReturning,
  readAnew,
  settle,
} from './page-entries-client'
import { movesInFrame, policyCovers, regionHasForm } from './router-policy'

/**
 * What /share.js offers to the scripts that bind to the page's own markup:
 * `mount` binds what a move put in the frame. A page loaded whole is bound
 * by the scripts themselves.
 */
type SlidePage = { mount: (region: Element) => void }

const slidePage = () =>
  (window as unknown as { slidePage?: SlidePage }).slidePage

/** Whether a region holds components that were compiled with hydration. */
const hasIslands = (region: Element) =>
  region.hasAttribute(BF_SCOPE) ||
  region.hasAttribute(BF_HOST) ||
  region.querySelector(`[${BF_SCOPE}],[${BF_HOST}]`) !== null

const HINT: typeof SESSION_HINT_KEY = 'slide:session'
/** Whether the service told this browser last that nobody is signed in. */
const isSignedOut = () => {
  try {
    return JSON.parse(localStorage.getItem(HINT) ?? 'null')?.signedIn === false
  } catch {
    return false
  }
}
/**
 * The pages of a signed-in reader are for nobody else to find in the browser, so
 * it is told to write none of them down, and the service is told so too
 * (unkept-middleware.ts).
 */
const asking = (init?: RequestInit): RequestInit | undefined => {
  if (isSignedOut()) return init
  const headers = new Headers(init?.headers)
  headers.set('Cache-Control', 'no-store')
  return { ...init, headers, cache: 'no-store' }
}

/**
 * The policy this document was loaded with. Every page moved in runs under it, and
 * a reader who goes back or on finds any page there that it covers. It is asked
 * for once, by a request that reads no body. Null where it is not known.
 */
const loaded = location.href
let ofDocument: string | null | undefined
const policyOfDocument = async () => {
  try {
    const response = await window.fetch(loaded, asking({ method: 'HEAD' }))
    return response.headers.get('Content-Security-Policy')
  } catch {
    return null
  }
}
/** A link leads on from the policy of the page last moved in (F44-AC58). */
let ofPage: string | null | undefined
/** What the pages asked for said about themselves, until one is moved in. */
const policies = new Map<string, string>()
const withoutHash = (href: string) => href.split('#')[0] ?? href

/**
 * Answers for a page that is not to be moved in. The router follows a link to it.
 * An entry gone back to is read anew here: followed, it would lose its place.
 */
const loadWhole = () => {
  if (!isReturning()) return new Response(null, { status: 409 })
  readAnew()
  return new Promise<Response>(() => {})
}

const options: RouterOptions = {
  // A page moved in runs under the policy of the page before it, so a page
  // that needs more than that (a form, where the page before allows none) is
  // not moved in: the answer is refused, and the router loads it whole.
  fetch: async (input, init) => {
    const response = await window.fetch(input, asking(init))
    if (!response.ok) return response
    const stylesheet =
      document.head
        .querySelector('link[data-service-stylesheet]')
        ?.getAttribute('href') ?? null
    if (response.headers.get('X-Service-Stylesheet') !== stylesheet)
      return loadWhole()
    const incoming = response.headers.get('Content-Security-Policy')
    ofDocument ??= await policyOfDocument()
    const here = isReturning() ? ofDocument : (ofPage ?? ofDocument)
    const hasForm = regionHasForm(await response.clone().text())
    if (
      incoming === null ||
      here === null ||
      !policyCovers(here, incoming, hasForm)
    )
      return loadWhole()
    policies.set(withoutHash(response.url), incoming)
    expectPage()
    noteName(response.url)
    return response
  },
  shouldIntercept: (link) => {
    const isMove = movesInFrame({
      href: link.href,
      from: location.href,
      router: link.dataset.bfRouter,
      download: link.hasAttribute('download'),
      target: link.getAttribute('target'),
      rel: link.getAttribute('rel'),
    })
    if (isMove) goOn()
    return isMove
  },
  // Nothing is fetched ahead of a click: a page may answer for the one who
  // asks (an author's own slides start a one-time session when read), and
  // a page kept for a few seconds could outlive what it showed.
  prefetch: false,
  cacheFreshMs: 0,
  cacheStaleMs: 0,
  // The client runtime is the one the components were built against; it is
  // loaded only when the page that moved in has components.
  rehydrate: async (region) => {
    settle()
    ofPage = policies.get(withoutHash(location.href))
    if (hasIslands(region)) {
      const runtime = await import('@barefootjs/client/runtime')
      runtime.rehydrateScope(region)
    }
    slidePage()?.mount(region)
  },
  dispose: async (region) => {
    arrive()
    moveName()
    if (hasIslands(region)) {
      const runtime = await import('@barefootjs/client/runtime')
      runtime.disposeScope(region)
    }
  },
}

// Going back or forward between the entries of the page on screen moves to
// no other page, even where the page rewrote its address; the router would
// load that address. Heard before the router's own listener (added first),
// this stops the router, so it skips the event, and starts it again on the
// address on screen. Other listeners, such as vertical reading's, still hear
// the event.
let router: ReturnType<typeof startRouter> | undefined
window.addEventListener('popstate', (event) => {
  if (!isOnScreen(event.state)) return goBack()
  if (!router) return
  router.stop()
  router = startRouter(options)
})
router = startRouter(options)

mountOpenSlides()
