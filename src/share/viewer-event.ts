import type { EventCommunityView } from '../communities/community'
import { linkLabelOf } from '../links/link'
import { eventPagePath } from '../links/link-address'
import { siteNameOf, type NamedEvent } from '../links/link-heading'
import { type KeptWords, shownWords } from '../translations/shown-words'
import { isGathering } from './link-row'
import type { ViewerLink } from './viewer-parts-store'

/** An event the slides were presented at, with the community it is shown with. */
export type ViewerEvent = NamedEvent &
  Readonly<{
    id: number
    /** Its address (`events.url`), which its page of links is found by. */
    url: string
    community: EventCommunityView | null
  }>

/** Where an event's page is: the page of links of its address (F45). */
export const eventHref = (event: Pick<ViewerEvent, 'url'>) =>
  eventPagePath(event.url)

/** An event as it stands under the name of who spoke there (F24-AC57). */
export type ShownEvent = Readonly<{
  name: string
  /** What it is called itself, where its reader is shown another name (F50-AC313). */
  original?: string
  href: string
  /** Its page of links, or its own site while it has none. */
  to: 'page' | 'site'
}>

/**
 * The event that is named with who spoke, which is the first that was linked, and the
 * links that are left to stand under the slides (F24-AC57, F24-AC58).
 */
export function eventAndLinks(
  links: readonly ViewerLink[],
  events: readonly ViewerEvent[],
  words?: KeptWords,
): Readonly<{ event: ShownEvent | null; links: readonly ViewerLink[] }> {
  const [first] = events
  const isOfFirst = (link: ViewerLink) =>
    link.kind === 'event' && link.eventId === first?.id
  const link = links.find(isOfFirst)
  if (!first || !link) return { event: null, links }
  // Only their author opens slides whose title for it is not its heading yet.
  const name = first.name ?? first.firstTitle ?? link.title
  const { text, original } = shownWords(name ?? siteNameOf(first), words)
  return {
    event: {
      name: text,
      original,
      ...(link.pagePath
        ? { to: 'page', href: link.pagePath }
        : { to: 'site', href: link.href }),
    },
    links: links.filter((other) => !isOfFirst(other)),
  }
}

/** The names of gatherings and communities that such a page shows. */
export function viewerNames(
  links: readonly ViewerLink[],
  events: readonly ViewerEvent[],
) {
  const { event, links: others } = eventAndLinks(links, events)
  return [
    ...(event ? [event.name] : []),
    ...others
      .filter(isGathering)
      .flatMap((link) => [linkLabelOf(link), link.community?.name ?? '']),
  ]
}
