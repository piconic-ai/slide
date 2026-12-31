import { linkLabelOf, siteNameOf, type LinkKind } from '../links/link'
import { type KeptWords, shownWords } from '../translations/shown-words'
import type { ViewerLink } from './viewer-parts-store'
import { xPostId } from './x-post'

/** A link as it stands under the slides (F27-AC93). */
export type LinkRow = Readonly<{
  kind: LinkKind
  href: string
  title: string
  /** What it is called itself, where its reader is shown another name (F50-AC313). */
  original?: string
  /** What is said under the title: the site, or the community it belongs to. */
  under: string | null
  underOriginal?: string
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

/**
 * Whether a link is called by a name: of an event, or as a page of links here is headed
 * (F50-AC308). Any other has the title of what it leads to elsewhere.
 */
export const isGathering = ({ kind, community }: ViewerLink) =>
  kind === 'event' || community !== undefined

/** One of a community leads to its page of links, any other to the site (F45-AC61, F45-AC62, F45-AC65). */
export function linkRowOf(link: ViewerLink, words?: KeptWords): LinkRow {
  const { kind, href, pagePath } = link
  const label = linkLabelOf(link)
  const { text: title, original } = isGathering(link)
    ? shownWords(label, words)
    : { text: label }
  if (link.community && pagePath) {
    const community = shownWords(link.community.name, words)
    return {
      kind,
      to: 'page',
      href: pagePath,
      title,
      original,
      under: community.text,
      underOriginal: community.original,
    }
  }
  const under = link.title === null ? null : siteNameOf(href)
  return {
    kind,
    to: 'site',
    href,
    title,
    original,
    under,
    pagePath,
    post: xPostId(href),
  }
}
