/**
 * Which links the page's router takes over. A move between the service's
 * pages replaces the page inside the frame; every other move is the
 * browser's own, a whole page load.
 *
 * Pure: the entry (`router-client.ts`) reads a link and passes what it found,
 * so the decision is tested without a browser.
 */

/**
 * Paths whose answer is not a page to put in the frame: signing in and out
 * and leaving the service change who the visitor is, so the header and the
 * page are read again; the header of /upload is without the way to it; the
 * rest answer with data or a document of their own.
 */
const WHOLE_PAGE_PREFIXES = [
  '/auth/',
  '/login',
  '/welcome',
  '/account/',
  '/api/',
  '/oauth/',
  '/mcp',
  '/oembed',
  '/embed/',
  // And /uploads/, where the parts of a slide are sent.
  '/upload',
] as const

/** What a link says about itself, as the entry read it. */
export type LinkFacts = Readonly<{
  /** The link's resolved address. */
  href: string
  /** The address of the page the link is on. */
  from: string
  /** The `data-bf-router` attribute: `false` hands the link to the browser. */
  router: string | undefined
  download: boolean
  target: string | null
  rel: string | null
}>

/**
 * The viewer of slides: `/@handle/slug` and the pages of it, and what is under
 * /view/, slides that a community lists from another site. It frames slides
 * and runs under a policy of its own (no form, a frame for one deck), and its
 * header is without the way to /upload, so a move into it or out of it is a
 * page load; a profile, `/@handle`, is a page of the frame.
 */
const VIEWER_PATH = /^\/(?:@[^/]+\/[^/]+|view\/)/

/**
 * The page where an article is written. A move into it or out of it is a
 * page load, so the browser asks before leaving with unsaved text; a move
 * inside the frame would skip that question.
 */
const ARTICLE_EDITOR_PATH = /^\/my\/slides\/[^/]+\/article\/?$/

/** Whether a path answers with something other than a page of the frame. */
export const isWholePagePath = (path: string) =>
  VIEWER_PATH.test(path) ||
  ARTICLE_EDITOR_PATH.test(path) ||
  WHOLE_PAGE_PREFIXES.some((prefix) => path.startsWith(prefix))

/** Whether the router moves to this link's page inside the frame. */
export function movesInFrame(link: LinkFacts): boolean {
  if (link.router === 'false' || link.download) return false
  if (link.target && link.target !== '_self') return false
  if ((link.rel ?? '').split(/\s+/).includes('external')) return false
  let to: URL
  let from: URL
  try {
    to = new URL(link.href)
    from = new URL(link.from)
  } catch {
    return false
  }
  if (to.origin !== from.origin) return false
  // The language is read from the address, so the header and the footer
  // are worded again by a whole page load.
  if (to.searchParams.has('lang')) return false
  if (isWholePagePath(to.pathname)) return false
  // A page that is not a page of the frame (the consent screen, with the
  // narrow policy it keeps) is left by a page load, whatever the link.
  if (isWholePagePath(from.pathname)) return false
  // A link to a place on the same page is the browser's to scroll to.
  return !(
    to.hash &&
    to.pathname === from.pathname &&
    to.search === from.search
  )
}

/** Splits a policy into its directives, in order: name and sources. */
const directivesOf = (policy: string): [string, string[]][] =>
  policy
    .split(';')
    .map((directive) => directive.trim().split(/\s+/))
    .filter(([name]) => name)
    .map(([name, ...sources]) => [name, sources])

/** Whether a source of the page moved to is allowed by one of the page moved from. */
const covers = (allowed: readonly string[], source: string) =>
  allowed.some((one) => {
    if (one === source) return true
    // A wildcard host covers the hosts under it.
    const wildcard = /^(\w+:)\/\/\*\.(.+)$/.exec(one)
    const host = /^(\w+:)\/\/([^/]+)/.exec(source)
    return (
      wildcard !== null &&
      host !== null &&
      host[1] === wildcard[1] &&
      host[2]?.endsWith(`.${wildcard[2]}`) === true
    )
  })

/** Directives that take what the page asks for from `default-src` when absent. */
const FALLS_BACK = new Set([
  'img-src',
  'frame-src',
  'connect-src',
  'style-src',
  'font-src',
])

/** Directives no page asks anything of, whatever another page names. */
const NOT_ASKED = new Set(['default-src', 'base-uri', 'frame-ancestors'])

/** The sources a policy gives a directive, as the browser would answer for it. */
const allowedBy = (policy: [string, string[]][], name: string) => {
  const own = policy.find(([key]) => key === name)?.[1]
  if (own || !FALLS_BACK.has(name)) return own
  return policy.find(([key]) => key === 'default-src')?.[1]
}

/** Whether what a policy gives a directive allows the sources asked of it. */
const allows = (
  allowed: readonly string[] | undefined,
  name: string,
  sources: readonly string[],
) => {
  const asked = sources.filter((source) => source !== "'none'")
  if (asked.length === 0) return true
  // No form-action at all allows every form; no other directive is open.
  if (allowed === undefined) return name === 'form-action'
  return asked.every((source) => covers(allowed, source))
}

/**
 * Whether a page whose policy is `current` may bring in the page whose
 * policy is `incoming` without a page load: every source the incoming page
 * names is allowed by the current one, as the current policy would answer
 * for it. `form-action` counts only when the page has a form, since it is
 * the one directive that no `default-src` stands in for, and a page without
 * a form asks nothing of it.
 */
export function policyCovers(
  current: string,
  incoming: string,
  hasForm: boolean,
): boolean {
  const have = directivesOf(current)
  return directivesOf(incoming)
    .filter(([name]) => !NOT_ASKED.has(name))
    .filter(([name]) => hasForm || name !== 'form-action')
    .every(([name, sources]) => allows(allowedBy(have, name), name, sources))
}

/** Whether the region of a page, as the server wrote it, holds a form. */
export const regionHasForm = (html: string) =>
  /<form[\s>]/.test(/<main bf-region[\s\S]*?<\/main>/.exec(html)?.[0] ?? '')

/** The history state key naming the page that made an entry. */
export const PAGE_ENTRY_KEY = 'slidePage'

const stateObject = (state: unknown): object =>
  typeof state === 'object' && state !== null ? state : {}

/** The entry's state, marked as made by `page`; the state it had is kept. */
export const markedEntry = (state: unknown, page: string) => ({
  ...stateObject(state),
  [PAGE_ENTRY_KEY]: page,
})

/** The mark of the page that made an entry, where it left one. */
export function pageOfEntry(state: unknown): string | undefined {
  const page = (stateObject(state) as Record<string, unknown>)[PAGE_ENTRY_KEY]
  return typeof page === 'string' ? page : undefined
}

/**
 * Whether going back or forward to an entry stays on the page on screen,
 * `page`. The router loads a page whenever the address differs from the one
 * it last showed, but a page may rewrite its own address (the viewer follows
 * the slide's page) and add entries of its own (vertical reading), so the
 * address alone cannot tell; the mark the page left on its entries can.
 */
export const entryOfPage = (state: unknown, page: string) =>
  pageOfEntry(state) === page

/** The history state key naming where the page of an entry was scrolled. */
const PLACE_KEY = 'slidePlace'

/** The entry's state, with the place its page is left at. */
export const placedEntry = (state: unknown, place: number) => ({
  ...stateObject(state),
  [PLACE_KEY]: place,
})

/** Where the page of an entry was left; the top, where none was told. */
export function placeOfEntry(state: unknown): number {
  const place = (stateObject(state) as Record<string, unknown>)[PLACE_KEY]
  return typeof place === 'number' && place > 0 ? place : 0
}
