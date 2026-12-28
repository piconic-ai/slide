import { linkLabelOf, siteNameOf, type LinkKind } from '../links/link'
import type { ViewerLink } from './viewer-parts-store'
import { xPostId } from './x-post'

/** A link as it stands under the slides (F27-AC93). */
export type LinkRow = Readonly<{
  kind: LinkKind
  href: string
  title: string
  /** What is said under the title: the site, or the community it belongs to. */
  under: string | null
}> &
  (
    | Readonly<{ to: 'page' }>
    /** It leaves the service, which shows its address first (F27-AC53). */
    | Readonly<{
        to: 'site'
        /** The page of the slides that carry the same link. */
        pagePath?: string | undefined
        /** The post on X that stands in its place (F03-AC210); null for no post. */
        post: string | null
      }>
  )

/** One of a community leads to its page of links, any other to the site (F45-AC61, F45-AC62, F45-AC65). */
export function linkRowOf(link: ViewerLink): LinkRow {
  const { kind, href, pagePath } = link
  const title = linkLabelOf(link)
  if (link.community && pagePath)
    return {
      kind,
      to: 'page',
      href: pagePath,
      title,
      under: link.community.name,
    }
  const under = link.title === null ? null : siteNameOf(href)
  return { kind, to: 'site', href, title, under, pagePath, post: xPostId(href) }
}
