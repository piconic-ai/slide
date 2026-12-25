import { comparedUrlOf } from './normalize'

/**
 * The key related links are gathered by on one page (F45): the compared form
 * of the address without the query names that only say where a video starts
 * (`gatheredWithout` in `url-rules.ts`; F45-AC5, F45-AC23). Links of the kind
 * "event" are gathered by the key of their event instead
 * (`src/events/event-url.ts`). `href` is an address as parseHttpsUrl keeps it.
 */
export function gatherKeyOf(href: string): string {
  // One step drops only one leading `www.`, and the site of a host is found
  // only once it has none (`www.www.youtube.com`), so the steps go on until
  // the key stays as it is: the key saved for a link is the one its page
  // looks up (`linkTargetOf`). A step that changes the key makes it shorter
  // or is one of the few site rules, so the bound is never reached.
  let key = gatheredOnce(href)
  for (let step = href.length / 'www.'.length + 12; step > 0; step -= 1) {
    const next = gatheredOnce(key)
    if (next === key) break
    key = next
  }
  return key
}

const gatheredOnce = (href: string): string =>
  comparedUrlOf(href, (site) => site?.gatheredWithout ?? [])

/**
 * The host name an address was written with: lower case, without a final dot
 * and a port. A leading `www.` stays, since a community's link is matched
 * against it as written (F30-AC65).
 */
export const linkHostOf = (href: string): string =>
  new URL(href).hostname.replace(/\.$/u, '')

/**
 * The order of a list of slides: the most recently published first. Two authors
 * may give one name to slides of the same second.
 */
export const newestFirst = (
  a: Readonly<{ publishedAt: number; slug: string; handle: string }>,
  b: Readonly<{ publishedAt: number; slug: string; handle: string }>,
) =>
  b.publishedAt - a.publishedAt ||
  inOrder(a.slug, b.slug) ||
  inOrder(a.handle, b.handle)

const inOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
