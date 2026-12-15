import { z } from 'zod'
import { charsOf, type ReceiveCaps } from './receive-caps'

const maximum = 1_000_000_000
const nonnegativeInteger = z.number().int().nonnegative().max(maximum)
const positiveInteger = z.number().int().positive().max(maximum)
const schema = z.strictObject({
  // The service does not check that posted sentences belong to the slide
  // (undecided in the spec), so anyone can spend a public author's window.
  // Without this explicit acknowledgement the feature stays off, so that
  // setting a budget alone cannot switch it on.
  uncheckedSentencesAccepted: z.literal(true),
  // A unit is a yardstick set near one yen, not a billed amount: the ledger
  // counts source characters, and unitsPerMillionChars converts units into
  // characters. The real bill is Cloudflare's, and this limit does not read it.
  monthlyBudgetUnits: nonnegativeInteger,
  authorMonthlyBudgetUnits: nonnegativeInteger,
  unitsPerMillionChars: z.number().positive().max(maximum),
  authorWindowSeconds: positiveInteger,
  authorPagesPerWindow: nonnegativeInteger,
  maxSentences: positiveInteger,
  maxSentenceChars: positiveInteger,
  maxTotalChars: positiveInteger,
})

/** TRANSLATION_LIMITS as read. Off until every value is set and valid. */
export type TranslationLimits =
  | Readonly<{ kind: 'off' }>
  | Readonly<{
      kind: 'on'
      monthlyBudgetUnits: number
      authorMonthlyBudgetUnits: number
      unitsPerMillionChars: number
      authorWindowSeconds: number
      authorPagesPerWindow: number
      caps: ReceiveCaps
    }>

export type TranslationLimitsOn = Extract<TranslationLimits, { kind: 'on' }>

/** The source characters a budget pays for, rounded down. */
function monthlyCharsOf(
  monthlyBudgetUnits: number,
  unitsPerMillionChars: number,
): number {
  return Math.floor((monthlyBudgetUnits * 1_000_000) / unitsPerMillionChars)
}

export function parseTranslationLimits(input: unknown): TranslationLimits {
  const parsed = schema.safeParse(input)
  if (!parsed.success) return { kind: 'off' }
  // A price so small that the month's characters overflow would lift the limit.
  const { monthlyBudgetUnits, unitsPerMillionChars } = parsed.data
  if (
    !Number.isSafeInteger(
      monthlyCharsOf(monthlyBudgetUnits, unitsPerMillionChars),
    )
  )
    return { kind: 'off' }
  const {
    uncheckedSentencesAccepted: _accepted,
    maxSentences,
    maxSentenceChars,
    maxTotalChars,
    ...policy
  } = parsed.data
  return {
    kind: 'on',
    ...policy,
    caps: { maxSentences, maxSentenceChars, maxTotalChars },
  }
}

/** Every translation has fixed prompt and output costs, so the monthly budget
 * counts even a short page as at least this many characters.
 */
export const MIN_CHARS_PER_PAGE = 100

export type Reservation = Readonly<{
  ownerUserId: string
  /** Charged characters: the greater of the source length and the minimum. */
  chars: number
  now: number
  monthStart: number
  monthlyChars: number
  /** Source characters chargeable to one author per month. Without this cap,
   * one author could spend the entire remaining monthly budget. */
  authorMonthlyChars: number
  windowStart: number
  pagesPerWindow: number
}>

export function reservationOf(
  limits: TranslationLimitsOn,
  input: Readonly<{
    ownerUserId: string
    sentences: readonly string[]
    now: number
  }>,
): Reservation {
  const { ownerUserId, sentences, now } = input
  const date = new Date(now * 1000)
  return {
    ownerUserId,
    chars: Math.max(charsOf(sentences), MIN_CHARS_PER_PAGE),
    now,
    monthStart: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000,
    monthlyChars: monthlyCharsOf(
      limits.monthlyBudgetUnits,
      limits.unitsPerMillionChars,
    ),
    authorMonthlyChars: monthlyCharsOf(
      limits.authorMonthlyBudgetUnits,
      limits.unitsPerMillionChars,
    ),
    windowStart: now - limits.authorWindowSeconds,
    pagesPerWindow: limits.authorPagesPerWindow,
  }
}
