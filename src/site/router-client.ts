// The client of every service page: moves between pages inside the frame.
// Built with the components (vite.config.ts) as /components/assets/router.js,
// loaded by PageScripts after /share.js. See docs/dev/f03-sharing.md,
// "画面の移り方".
import { startRouter, type RouterOptions } from '@barefootjs/router'
import { BF_HOST, BF_REGION, BF_SCOPE } from '@barefootjs/shared'
import type { SESSION_HINT_KEY } from './account-menu-client'
import { showCoversThere } from './cover-fallback-client'
import { moveName, noteName } from './heading-motion-client'
import { lastChange, mountKeptPage } from './kept-page-client'
import { mountLookedSlide } from './looked-slide-client'
import { mountOpenSlides } from './open-slide-client'
import {
  arrive,
  expectPage,
  goBack,
  goOn,
  isOnScreen,
  isReturning,
  readAnew,
  readKeptAnew,
  settle,
} from './page-entries-client'
import { mountQuietFocus } from './quiet-focus-client'
import { movesInFrame, policyCovers, regionHasForm } from './router-policy'
import { mountSlideRows } from './slide-rows-client'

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
 * it is told to write none of them down.
 */
const asking = (init?: RequestInit): RequestInit | undefined =>
  isSignedOut() ? init : { ...init, cache: 'no-store' }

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
type Kept = Parameters<ReturnType<typeof mountKeptPage>['moved']>[0]
/** What the pages asked for said about themselves, by their addresses. */
const asked = new Map<
  string,
  Readonly<{ policy: string; scripts: readonly string[]; kept: Kept }>
>()
const withoutHash = (href: string) => href.split('#')[0] ?? href

const keptPage = mountKeptPage(window, readKeptAnew)
const lookAgain = mountLookedSlide()
mountSlideRows()
mountQuietFocus()
/** Whether a page says itself that nobody may write it down. */
const saysNoStore = (response: Response) =>
  /\bno-store\b/.test(response.headers.get('Cache-Control') ?? '')

/**
 * Answers for a page that is not to be moved in. The router follows a link to it.
 * An entry gone back to is read anew here: followed, it would lose its place.
 */
const loadWhole = () => {
  if (!isReturning()) return new Response(null, { status: 409 })
  readAnew()
  return new Promise<Response>(() => {})
}

/**
 * The scripts of the parts that are on their way. The router would have a page
 * that is on the screen already wait for them before it gets its entry: a reader
 * who went back at once would leave the page before it as well, and one who went on
 * would not find it again. So they are waited for once it has its entry, also those
 * of its parts that the page before had asked for. Nothing else is waited for in
 * between either, not even for a moment, in which the router would not hear them.
 */
const coming = new Map<string, Promise<unknown>>()
/**
 * Those that did not come. The router takes each for loaded, and asks for it no
 * more: it is asked for again with the next page that uses it.
 */
const lost = new Set<string>()
const askFor = (path: string) => {
  coming.set(
    path,
    import(path).catch(() => lost.add(path)),
  )
}
/** The scripts of the page on screen. */
let scripts: readonly string[] = []
/** Counts the pages that are moved in, and the last that has got its entry. */
let moves = 0
let settled = 0
const OPEN_MENU = 'details[data-menu][open]'

/** Ends the parts of a page that is off the screen. */
async function disposeParts(region: Element) {
  if (!hasIslands(region)) return
  const runtime = await import('@barefootjs/client/runtime')
  runtime.disposeScope(region)
}

const options: RouterOptions = {
  // A page moved in runs under the policy of the page before it, so a page
  // that needs more than that (a form, where the page before allows none) is
  // not moved in: the answer is refused, and the router loads it whole.
  fetch: async (input, init) => {
    // Before the answer, which does not show what is changed meanwhile.
    const address = new URL(String(input), location.href)
    const readAfter = lastChange(window, address.pathname)
    const response = await window.fetch(input, asking(init))
    if (!response.ok) return response
    const stylesheet =
      document.head
        .querySelector('link[data-service-stylesheet]')
        ?.getAttribute('href') ?? null
    if (response.headers.get('X-Service-Stylesheet') !== stylesheet)
      return loadWhole()
    const policy = response.headers.get('Content-Security-Policy')
    ofDocument ??= await policyOfDocument()
    const here = isReturning() ? ofDocument : (ofPage ?? ofDocument)
    const html = await response.clone().text()
    if (
      policy === null ||
      here === null ||
      !policyCovers(here, policy, regionHasForm(html))
    )
      return loadWhole()
    asked.set(withoutHash(response.url), {
      policy,
      scripts: Array.from(html.matchAll(/"([^"]+\.js)"/g), ([, path]) => path!),
      kept: { mayBeKept: !saysNoStore(response), readAfter },
    })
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
  loadModule: async (script) => askFor(new URL(script).pathname),
  rehydrate: async (region) => {
    showCoversThere(region)
    const move = moves
    // Once for all the regions of a page: by the second, the reader may be on
    // their way back, on the entry of another page.
    if (settled !== move) {
      settled = move
      settle()
      lookAgain()
      const page = asked.get(withoutHash(location.href))
      ofPage = page?.policy
      scripts = page?.scripts ?? []
      keptPage.moved(page?.kept ?? { mayBeKept: false, readAfter: null })
      for (const path of scripts) if (lost.delete(path)) askFor(path)
    }
    await Promise.all(
      [...coming].map(([path, part]) => scripts.includes(path) && part),
    )
    // The reader has gone on meanwhile, to a page that starts its own parts.
    if (move !== moves) return
    if (hasIslands(region)) {
      const runtime = await import('@barefootjs/client/runtime')
      runtime.rehydrateScope(region)
    }
    slidePage()?.mount(region)
  },
  dispose: (region) => {
    moves += 1
    arrive()
    moveName()
    // The menu that the page was chosen from is in the header, which stays.
    for (const menu of document.querySelectorAll<HTMLDetailsElement>(OPEN_MENU))
      menu.open = false
    void disposeParts(region)
  },
}

/** A document that shows nothing, and so loads no picture. */
const elsewhere = document.implementation.createHTMLDocument('')
/**
 * As it starts, the router copies the regions of the page, to tell later what has
 * changed. Chromium loads the pictures of a copy at once, those too that are to wait
 * until they are near (F44-AC49) where `loading` is written after `src`, unless the
 * copy is made for another document (piconic-ai/barefootjs#4368).
 */
function start() {
  const regions = [...document.querySelectorAll(`[${BF_REGION}]`)]
  for (const region of regions)
    region.cloneNode = (deep) => elsewhere.importNode(region, deep)
  const started = startRouter(options)
  for (const region of regions) Reflect.deleteProperty(region, 'cloneNode')
  return started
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
  router = start()
})
router = start()

// The router brings the focus to the first heading of a page. Where there is none
// it takes the first region, which is in the header: the page itself is the last one
// (F03-AC53).
document.addEventListener('focusin', ({ target }) => {
  if (!(target instanceof Element)) return
  if (!target.matches('.site-header [bf-region]')) return
  const main = document.querySelector('main')
  main?.setAttribute('tabindex', '-1')
  main?.focus({ preventScroll: true })
})

mountOpenSlides()
