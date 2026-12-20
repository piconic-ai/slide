import { embedPath } from '../embed/code'
import { PAGE_POLICY } from '../decks/pages'
import { parseSharePath, sharePath } from '../share/path'

export const targetOf = (input: unknown) => {
  if (typeof input !== 'string') return null
  const path = parseSharePath(input)
  if (path.kind !== 'deck' && path.kind !== 'page') return null
  const page = path.kind === 'page' ? path.page : undefined
  return {
    handle: path.handle,
    slug: path.slug,
    slide: sharePath(path.handle, path.slug, page),
    embed: embedPath(path.handle, path.slug, page),
  }
}

/**
 * The page's own policy, plus a frame for this service's own embed page:
 * the slides being reported. No author's origin is named here; the embed
 * page frames those under its own policy.
 */
export const REPORT_PAGE_POLICY = `${PAGE_POLICY}; frame-src 'self'`
