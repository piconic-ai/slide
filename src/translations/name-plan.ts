import type { WrittenNames } from './name-prompt'
import { hasKanaOrKanji } from './source-language'

/** A community whose name is a part of another name, and how far it is written. */
export type NamePart = Readonly<{
  name: string
  /** Null while it is not written. */
  translated: string | null
  /** Whether that is as today's instruction has it. */
  isCurrent: boolean
  /** When it was last asked for; null for never. */
  askedAt: number | null
}>

/** For so long words that were asked for in vain are left alone. */
const AGAIN_SECONDS = 60 * 60
/** Words that were asked for no later than this may be asked for again. */
export const dueSince = (now: number) => now - AGAIN_SECONDS

/** How many of a list are written after its page: there is half a minute for all. */
const NAMES_AT_MOST = 20

/** What is to be asked for: the communities, and then the names that they are a part of. */
export type NamePlan = Readonly<{
  known: WrittenNames
  communities: readonly string[]
  names: readonly string[]
  /** Communities that are not written, and that nobody may ask for yet. */
  waited: readonly string[]
}>

/**
 * An event with the name of its community in it has that as the community has it
 * (F50-AC306), and is written once. So the communities come first, and an event waits
 * for as long as its community is not written.
 */
export function planNames(
  names: readonly string[],
  found: readonly NamePart[],
  now: number,
): NamePlan {
  const known = new Map<string, string>()
  const communities: string[] = []
  const waited: string[] = []
  for (const { name, translated, isCurrent, askedAt } of found) {
    const isDue = askedAt === null || askedAt <= dueSince(now)
    if (translated !== null && (isCurrent || !isDue))
      known.set(name, translated)
    else if (!hasKanaOrKanji(name)) continue
    else if (isDue) communities.push(name)
    else waited.push(name)
  }
  const first = communities.slice(0, NAMES_AT_MOST)
  return {
    known,
    communities: first,
    names: withoutParts(names, waited)
      .filter((name) => !communities.includes(name))
      .slice(0, NAMES_AT_MOST - first.length),
    waited: [...waited, ...communities.slice(NAMES_AT_MOST)],
  }
}

/** The names that have none of these in them. */
export const withoutParts = (
  names: readonly string[],
  parts: readonly string[],
) =>
  names.filter(
    (name) => !parts.some((part) => part !== name && name.includes(part)),
  )

const isLatinEnd = (text: string) => /[\p{Script=Latin}\d]$/u.test(text)
const isLatinStart = (text: string) => /^[\p{Script=Latin}\d]/u.test(text)
const beside = (left: string, right: string) =>
  left + (isLatinEnd(left) && isLatinStart(right) ? ' ' : '') + right

/**
 * A name with the communities in it as they are written already. So a model has nothing
 * to decide about them, and often nothing is left to ask it for.
 */
export function withKnown(name: string, known: WrittenNames): string {
  // The longest first: another may be a part of it.
  const parts = [...known].sort(([a], [b]) => b.length - a.length)
  return parts.reduce(
    (text, [part, written]) =>
      text
        .split(part)
        .reduce((left, right) => beside(beside(left, written), right)),
    name,
  )
}
