import { eventRefOf, sourceUrlOf, type EventService } from '../events/event-url'
import type { LinkTarget } from './link-address'

/** The parts of an event its heading and its way out are made of. */
export type NamedEvent = Readonly<{
  service: EventService
  ref: string
  host: string
  /** Its own address (`events.url`). */
  url: string
  /** The name it was given while names were kept (F45-AC11); null for none. */
  name: string | null
  /**
   * The title of the oldest titled link to it on a public slide (F45-AC10);
   * null for none. A draft's title is never here.
   */
  firstTitle: string | null
}>

/** The heading of a gathering with no public event link. */
export function gatheredHeading(
  target: LinkTarget,
  key: string,
  firstTitle: string | null,
  hasExternal: boolean,
  storedEvent?: Omit<NamedEvent, 'firstTitle'>,
): NamedEvent {
  const event =
    storedEvent ??
    (hasExternal && target.eventShaped && target.eventKey
      ? eventRefOf(target.eventKey)
      : null)
  return {
    service: event?.service ?? 'web',
    ref: event?.ref ?? '',
    host: event?.host ?? new URL(key).host,
    url: event?.url ?? key,
    name: storedEvent?.name ?? null,
    firstTitle,
  }
}

const SERVICE_NAMES: Readonly<Record<Exclude<EventService, 'web'>, string>> = {
  connpass: 'connpass',
  doorkeeper: 'Doorkeeper',
  luma: 'Luma',
}

/** The name of the site a link leads to: the service, or the host elsewhere. */
export const siteNameOf = (link: Pick<NamedEvent, 'service' | 'host'>) =>
  link.service === 'web' ? link.host : SERVICE_NAMES[link.service]

/** What the page of a slide calls an event, under the name of who spoke (F24-AC57). */
export const eventNameOf = (
  event: Pick<NamedEvent, 'service' | 'host' | 'name' | 'firstTitle'>,
): string => event.name ?? event.firstTitle ?? siteNameOf(event)

/**
 * The heading of the page of links of an address: the name kept for it, or
 * the first title saved on a public slide, or the site and the address
 * ("connpass https://connpass.com/event/410635/"). A reader of another
 * language may be shown it written otherwise (F50-AC306).
 */
export const headingOf = (
  link: Pick<NamedEvent, 'service' | 'host' | 'url' | 'name' | 'firstTitle'>,
): string => link.name ?? link.firstTitle ?? `${siteNameOf(link)} ${link.url}`

/**
 * What is gathered at an address, as far as its way out needs: an event,
 * with the host its oldest link on a public slide was written with, or any
 * other link, with the oldest such link's sanitized address.
 */
export type Gathered =
  | Readonly<{
      kind: 'event'
      event: Pick<NamedEvent, 'service' | 'ref' | 'url'>
      firstLinkHost: string | null
    }>
  | Readonly<{ kind: 'link'; firstLinkUrl: string }>

/**
 * Where the page leads readers (F45-AC42): a connpass event under the group
 * its oldest link named, any other event at its own address, and any other
 * link where its oldest link leads.
 */
export const sourceOf = (gathered: Gathered): string =>
  gathered.kind === 'event'
    ? sourceUrlOf(gathered.event, gathered.firstLinkHost)
    : gathered.firstLinkUrl

/** What decides whether the page of links of an address shows. */
export type PageFacts = Readonly<{
  /** The slides anyone may open that carry the link, each once. */
  publicDecks: number
  /** The authors of those slides. */
  authors: number
  /** `event`: the link is kept as an event (its shape, or the kind chosen). */
  kind: 'event' | 'link'
  /** Whether the address is an event of connpass, Doorkeeper or Luma. */
  eventShaped: boolean
  inCommunity: boolean
}>

/**
 * Whether the page shows: with a public slide, an event and a link in a
 * community always do (F45-AC3, F45-AC4); any other link needs slides of two
 * authors, so one person's address is no list of that person's slides
 * (F45-AC1, F45-AC2).
 */
export const pageShown = (facts: PageFacts): boolean =>
  facts.publicDecks >= 1 &&
  (facts.kind === 'event' ||
    facts.eventShaped ||
    facts.inCommunity ||
    facts.authors >= 2)
