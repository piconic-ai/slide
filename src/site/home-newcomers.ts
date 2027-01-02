import type { ListedCommunity } from '../communities/community'
import { initialOf } from '../communities/logo'
import type { Person } from '../follows/store'
import { profilePath } from '../share/path'
import {
  type KeptWords,
  type ShownWords,
  shownWords,
} from '../translations/shown-words'

/** How many people the top page shows, and how many communities. */
export const HOME_NEWCOMERS_SHOWN = 12

/** One of the new people of the top page (F44-AC46). */
export type HomePerson = Readonly<{
  handle: string
  name: string
  href: string
  /** Where their picture is served from; the initial shows under it. */
  avatarUrl: string | null
  initial: string
  /**
   * Whether they follow the reader. It only turns the button's words into
   * "Follow back" (F44-AC32).
   */
  followsYou: boolean
  /**
   * Whether the reader follows them: the button starts as pressed (F44-AC17,
   * F44-AC21).
   */
  following: boolean
}>

export const toHomePerson = (person: Person): HomePerson => {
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
 * Whom the page shows (F44-AC17): those the reader does not follow first, then
 * those they follow, each in the order given, up to `limit`. The two lists come
 * apart from the store, so a person in both (followed between the two reads)
 * stands once, where the first list put them.
 */
export const peopleToShow = <P extends Readonly<{ handle: string }>>(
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

/** One of the new communities of the top page, by its name alone (F44-AC46). */
export type HomeCommunity = Readonly<{
  handle: string
  name: ShownWords
  href: string
}>

export const toHomeCommunity = (
  { handle, name }: Pick<ListedCommunity, 'handle' | 'name'>,
  words?: KeptWords,
): HomeCommunity => ({
  handle,
  name: shownWords(name, words),
  href: profilePath(handle),
})
