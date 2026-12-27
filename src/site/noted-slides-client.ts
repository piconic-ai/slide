import { routeOf } from '@/zero/shared'
import { parseSharePath, sharePath } from '../share/path'
import type { SESSION_HINT_KEY } from './account-menu-client'

/**
 * Which slides the reader has notes on, as far as this tab knows. Those stand
 * elsewhere on their page, where they make room for the notes, and a cover that is
 * pressed in a list goes there (F53-AC4). It is kept for the tab, and for one
 * account: the page of the slides changes it, and the list that is gone back to
 * reads it.
 */
export const NOTED_SLIDES = 'noted-slides'
type Noted = Readonly<{ of: string; at: number; slides: readonly string[] }>

const HINT: typeof SESSION_HINT_KEY = 'slide:session'
/** After so long a list asks again: notes may come from another device. */
const FRESH_MS = 10 * 60 * 1000

const isPaths = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((path) => typeof path === 'string')

/** Who is signed in, by what a page of the service was told last. */
function reader() {
  const told = JSON.parse(localStorage.getItem(HINT) ?? 'null')
  return told?.signedIn === true ? String(told.login) : null
}

/** What the tab holds; null for what nothing can be made of. */
function held() {
  const text = sessionStorage.getItem(NOTED_SLIDES) ?? 'null'
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** What is known of whoever is signed in now; null for nothing. */
function known(): Noted | null {
  const of = reader()
  // The tab may hold that of an older service, or of someone else.
  const { of: whose, at, slides } = held() ?? {}
  return of !== null &&
    whose === of &&
    typeof at === 'number' &&
    isPaths(slides)
    ? { of, at, slides }
    : null
}

const keep = (noted: Noted) =>
  sessionStorage.setItem(NOTED_SLIDES, JSON.stringify(noted))

/** The slides that an address is of, whichever page it opens. */
function slidesOf(href: string) {
  const { pathname, search } = new URL(href, location.href)
  const share = parseSharePath(pathname)
  return share.kind === 'page'
    ? sharePath(share.handle, share.slug)
    : pathname + (share.kind === 'deck' ? '' : search)
}

export function isNoted(href: string) {
  try {
    return known()?.slides.includes(slidesOf(href)) ?? false
  } catch {
    // Where a tab can keep nothing, the slides move once more when they are there.
    return false
  }
}

/** The page of some slides tells whether there are notes on them now. */
export function rememberNoted(href: string, hasNotes: boolean) {
  try {
    const of = reader()
    if (of === null) return
    // Nothing was asked yet: a list still has to.
    const { at, slides } = known() ?? { at: 0, slides: [] }
    const path = slidesOf(href)
    const others = slides.filter((slide) => slide !== path)
    keep({ of, at, slides: hasNotes ? [...others, path] : others })
  } catch {}
}

/** Asks the service, where a list may need it and it was not asked lately. */
export async function learnNoted() {
  try {
    const of = reader()
    if (of === null || Date.now() - (known()?.at ?? 0) < FRESH_MS) return
    const at = Date.now()
    // One request at a time: this counts as asked.
    keep({ of, at, slides: known()?.slides ?? [] })
    const response = await fetch(routeOf('GET /api/sticky-notes/slides'), {
      credentials: 'same-origin',
      // Or the browser would not keep the list (unkept-middleware.ts).
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-store' },
    })
    const answer: { slides?: unknown } = response.ok
      ? await response.json()
      : {}
    // Meanwhile somebody else may have signed in here.
    if (of !== reader()) return
    // Signed out from elsewhere: there is nothing to know, nor to ask again soon.
    const slides = response.status === 401 ? [] : answer.slides
    if (isPaths(slides)) keep({ of, at, slides })
  } catch {}
}

/** Nobody is signed in any more, or somebody else. */
export function forgetNoted() {
  try {
    sessionStorage.removeItem(NOTED_SLIDES)
  } catch {}
}
