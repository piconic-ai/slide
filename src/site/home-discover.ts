import {
  toCommunityCard,
  type CardLogo,
  type ListedCommunity,
} from '../communities/community-card'
import { initialOf } from '../communities/logo'
import type { Person } from '../follows/store'
import type { Handle } from '../share/handle'
import { profilePath } from '../share/path'
import { toRecentDeck, type RecentDeck } from '../share/recent'
import type { PublicDeck } from '../share/store'
import { citedKey } from '../citations/cited-count'
import type { CommunityColor } from './cover-pattern'
import { sourceOf, type DeckSource } from './home-timeline'

/**
 * A person of the carousel (F44-AC19): who they are and nothing they did not
 * write for it. No place, site, bio or count stands on it.
 */
export type DiscoverPerson = Readonly<{
  handle: string
  name: string
  href: string
  /** Where their picture is served from; the initial shows under it. */
  avatarUrl: string | null
  initial: string
  /**
   * Whether they follow the reader. It only turns the button's words into
   * "Follow back"; the card says nothing else of it (F21-AC68).
   */
  followsYou: boolean
  /**
   * Whether the reader follows them: the button starts as "Following" and
   * a press unfollows (F44-AC17, F44-AC21).
   */
  following: boolean
}>

/** A community of the carousel (F44-AC20). */
export type DiscoverCommunity = Readonly<{
  handle: string
  name: string
  description: string
  href: string
  logo: CardLogo
}>

export type DiscoverGathering = Readonly<{
  title: string
  href: string
  communityName: string | null
  slideCount: number
  sampleTitles: readonly string[]
}>

/**
 * What the top page's carousels read. `signedIn` tells the follow buttons
 * whether a press follows or asks for a sign-in (F44-AC21, F44-AC22).
 */
export type HomeDiscover = Readonly<{
  gatherings: readonly DiscoverGathering[]
  signedIn: boolean
  people: readonly DiscoverPerson[]
  communities: readonly DiscoverCommunity[]
}>

/** A person as the carousel's card shows them. */
export const toDiscoverPerson = (person: Person): DiscoverPerson => {
  const name = person.name ?? person.handle
  return {
    handle: person.handle,
    name,
    href: profilePath(person.handle),
    avatarUrl: person.avatarUrl,
    initial: initialOf(name),
    followsYou: person.followsViewer,
    following: person.followedByViewer,
  }
}

/**
 * The people of the carousel (F44-AC17): those the reader does not follow
 * first, then those they follow, each in the order given, up to `limit`.
 * The two lists come apart from the store, so a person in both (followed
 * between the two reads) stands once, where the first list put them.
 */
export const carouselPeople = <P extends Readonly<{ handle: string }>>(
  notFollowed: readonly P[],
  followed: readonly P[],
  limit: number,
): readonly P[] => {
  const shown = new Set<string>()
  const people: P[] = []
  for (const person of [...notFollowed, ...followed]) {
    if (people.length >= limit) break
    if (shown.has(person.handle)) continue
    shown.add(person.handle)
    people.push(person)
  }
  return people
}

/** A listed community as the carousel's card shows it. */
export const toDiscoverCommunity = (
  community: ListedCommunity,
): DiscoverCommunity => {
  const card = toCommunityCard(community)
  return {
    handle: community.handle,
    name: card.name,
    description: card.description,
    href: card.href,
    logo: card.logo,
  }
}

/** A slide of the "following" tab, with where it comes from (F44-AC7). */
export type FollowingDeck = RecentDeck & Readonly<{ source: DeckSource }>

/** What the store reads of a slide of the "following" tab. */
export type FollowingSlide = PublicDeck &
  Readonly<{
    /** Whether its author is a person the reader follows. */
    viaPerson: boolean
    /** The community the reader follows that it is in, if any. */
    community: Readonly<{
      handle: Handle
      name: string
      color: CommunityColor
    }> | null
  }>

/**
 * The slides of the "following" tab, as the page draws them. A slide with
 * no source cannot come from the query; it is left out rather than drawn
 * with a wrong one.
 */
export const toFollowingDecks = (
  slides: readonly FollowingSlide[],
  contentBase: URL | null,
  /** How many decks cite each, by `handle/slug`; a deck left out has none. */
  citedBy: ReadonlyMap<string, number> = new Map(),
  eligibility?: ReadonlyMap<string, boolean>,
): readonly FollowingDeck[] =>
  slides.flatMap((slide) => {
    const source = sourceOf({
      person: slide.viaPerson,
      community: slide.community && {
        name: slide.community.name,
        href: profilePath(slide.community.handle),
        color: slide.community.color,
      },
    })
    if (source === null) return []
    return [
      {
        ...toRecentDeck(
          slide,
          contentBase,
          citedBy.get(citedKey(slide.handle, slide.slug)),
          eligibility,
        ),
        source,
      },
    ]
  })
