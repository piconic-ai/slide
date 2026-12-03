import type { Lang } from '../site/i18n'

// Changing the renderer also starts a fresh Worker isolate.
const RENDER_VERSION = 1
const MAX_ENTRIES = 32
const MAX_ENTRY_CHARS = 32 * 1024
const fragments = new Map<string, { body: string; html: string }>()

export const publicFragmentKey = (
  origin: string,
  deploymentId: string,
  revision: number,
  lang: Lang,
): string =>
  JSON.stringify([RENDER_VERSION, origin, deploymentId, revision, lang])

/** Read only after the request has checked the public deck and article in D1. */
export function readPublicFragment(
  key: string,
  body: string,
): string | undefined {
  const entry = fragments.get(key)
  // An article removed and recreated under the same slides can reuse a revision.
  return entry?.body === body ? entry.html : undefined
}

/** Only HTML independent of other decks' current visibility may be kept. */
export function keepPublicFragment(
  key: string,
  body: string,
  html: string,
): void {
  if (key.length + body.length + html.length > MAX_ENTRY_CHARS) return
  fragments.delete(key)
  if (fragments.size >= MAX_ENTRIES) {
    const oldest = fragments.keys().next()
    if (!oldest.done) fragments.delete(oldest.value)
  }
  fragments.set(key, { body, html })
}
