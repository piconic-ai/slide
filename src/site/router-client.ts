// The client of every service page: moves between pages inside the frame.
// Built with the components (vite.config.ts) as /components/assets/router.js,
// loaded by PageScripts after /share.js. See docs/dev/f03-sharing.md,
// "画面の移り方".
import { startRouter, type RouterOptions } from '@barefootjs/router'
import { BF_HOST, BF_SCOPE } from '@barefootjs/shared'
import type { SESSION_HINT_KEY } from './account-menu-client'
import { mountOpenSlides } from './open-slide-client'
import {
  entryOfPage,
  markedEntry,
  movesInFrame,
  pageOfEntry,
  policyCovers,
  regionHasForm,
} from './router-policy'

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
 * The policy of the page on screen, which a page moved in runs under. It is
 * asked for once, by a request that reads no body, and after that it is the
 * policy of the page last moved in. Null where it is not known.
 */
let here: string | null | undefined
const policyOfPageOnScreen = async () => {
  try {
    const response = await window.fetch(
      location.href,
      asking({ method: 'HEAD' }),
    )
    return response.headers.get('Content-Security-Policy')
  } catch {
    return null
  }
}
/** What the pages asked for said about themselves, until one is moved in. */
const policies = new Map<string, string>()
const withoutHash = (href: string) => href.split('#')[0] ?? href

/**
 * The page on screen leaves its mark on the history entries it stands on.
 * Every page moved in gets a new mark; entries the page adds itself
 * (vertical reading) carry the state over, and with it the mark. The entries
 * outlive the document: a page that is read anew keeps the mark it finds, which
 * its other entries have too, and a new mark says of which document it is, not to
 * be taken for one that another document left.
 */
const thisDocument = Math.random().toString(36).slice(2)
let moves = 0
let shown = ''
const markPageOnScreen = (mark = `${thisDocument}.${(moves += 1)}`) => {
  shown = mark
  try {
    history.replaceState(markedEntry(history.state, shown), '')
  } catch {
    // Unmarked, going back to the entry loads the page again, as before.
  }
}
markPageOnScreen(pageOfEntry(history.state))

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
      return new Response(null, { status: 409 })
    const incoming = response.headers.get('Content-Security-Policy')
    here ??= await policyOfPageOnScreen()
    const hasForm = regionHasForm(await response.clone().text())
    if (
      incoming === null ||
      here === null ||
      !policyCovers(here, incoming, hasForm)
    )
      return new Response(null, { status: 409 })
    policies.set(withoutHash(response.url), incoming)
    return response
  },
  shouldIntercept: (link) =>
    movesInFrame({
      href: link.href,
      from: location.href,
      router: link.dataset.bfRouter,
      download: link.hasAttribute('download'),
      target: link.getAttribute('target'),
      rel: link.getAttribute('rel'),
    }),
  // Nothing is fetched ahead of a click: a page may answer for the one who
  // asks (an author's own slides start a one-time session when read), and
  // a page kept for a few seconds could outlive what it showed.
  prefetch: false,
  cacheFreshMs: 0,
  cacheStaleMs: 0,
  // The client runtime is the one the components were built against; it is
  // loaded only when the page that moved in has components.
  rehydrate: async (region) => {
    markPageOnScreen()
    here = policies.get(withoutHash(location.href)) ?? null
    if (hasIslands(region)) {
      const runtime = await import('@barefootjs/client/runtime')
      runtime.rehydrateScope(region)
    }
    slidePage()?.mount(region)
  },
  dispose: async (region) => {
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
  if (!router || !entryOfPage(event.state, shown)) return
  router.stop()
  router = startRouter(options)
})
router = startRouter(options)

mountOpenSlides()
