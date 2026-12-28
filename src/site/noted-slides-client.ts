import { routeOf } from '@/zero/shared'
import { parseSharePath, sharePath } from '../share/path'
import { areAway } from '../sticky-notes/notes-away-client'
import { TO_NOTES } from '../sticky-notes/notes-tab'
import { hintedLogin } from './told-session-client'

/**
 * Which slides the reader has notes on, as far as this tab knows. Those stand
 * elsewhere on their page, where they make room for the notes, and a cover that is
 * pressed in a list goes there (F53-AC4). It is kept for the tab, and for one
 * account: the page of the slides changes it, and the list that is gone back to
 * reads it.
 */
export const NOTED_SLIDES = 'noted-slides'
type Noted = Readonly<{ of: string; at: number; slides: readonly string[] }>

/** After so long a list asks again: notes may come from another device. */
const FRESH_MS = 10 * 60 * 1000

const isPaths = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((path) => typeof path === 'string')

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
  const of = hintedLogin()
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

/**
 * Whether the slides make room for notes. What only a community has listed always
 * does, as its page has no menu to put them away with (F48-AC157).
 */
export function isNoted(href: string) {
  try {
    const slides = slidesOf(href)
    const isAway = areAway() && !href.endsWith(TO_NOTES)
    if (isAway && slides.startsWith('/@')) return false
    return known()?.slides.includes(slides) ?? false
  } catch {
    // Where a tab can keep nothing, the slides move once more when they are there.
    return false
  }
}

/** The page of some slides tells whether there are notes on them now. */
export function rememberNoted(href: string, hasNotes: boolean) {
  try {
    const of = hintedLogin()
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
    const of = hintedLogin()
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
    if (of !== hintedLogin()) return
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
