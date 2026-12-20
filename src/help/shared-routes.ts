import type { Context } from 'hono'
import { signupModeOf, type SignupMode } from '../auth/signup-mode'
import { alternateLinks } from '../site/i18n'
import { catalogFor } from './catalog'
import { HELP_CATALOG } from './default-catalog'
import { helpNumbers } from './numbers'
import { buildSearchIndex, type SearchIndex } from './search'

/** What a reader of one mode is shown: the articles, the numbers, the index. */
export type View = Readonly<{
  catalog: ReturnType<typeof catalogFor>
  numbers: ReturnType<typeof helpNumbers>
  index: () => Promise<SearchIndex>
}>

// The articles do not change while the Worker runs, and the setting that
// tells the modes apart is a deploy-time value, so each mode's view is built
// once, when it is first asked for, and kept. No database is read.
export const views = new Map<SignupMode, View>()

export function viewOf(c: Context<{ Bindings: Env }>): View {
  const mode = signupModeOf(c.env.OPEN_SIGNUP)
  const known = views.get(mode)
  if (known) return known
  const catalog = catalogFor(HELP_CATALOG, mode)
  const numbers = helpNumbers(mode)
  let index: Promise<SearchIndex> | undefined
  const made: View = {
    catalog,
    numbers,
    index: () => (index ??= buildSearchIndex(catalog, numbers)),
  }
  views.set(mode, made)
  return made
}

export const pageHeaders = (origin: string, url: URL, policy: string) => ({
  'Content-Security-Policy': policy,
  Link: alternateLinks(origin, url),
})
