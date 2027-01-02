import type { Later } from '../app/after-answer'
import type { Lang } from '../site/i18n'
import { takesTranslatedCovers } from '../site/translated-covers-shared-routes'
import { parseTranslationLimits, reservationOf } from './limits'
import type { TranslationLimitsOn } from './limits'
import { planNames, withKnown, withoutParts } from './name-plan'
import {
  nameMessages,
  NAMES_VERSION,
  parseName,
  type WrittenNames,
} from './name-prompt'
import { TRANSLATION_VERSION } from './prompt'
import {
  askedWords,
  inLines,
  NO_WORDS,
  sentencesOf,
  type KeptWords,
  type WordsKind,
} from './shown-words'
import { hasKanaOrKanji } from './source-language'
import { translatePage } from './translate-page'
import { reserveTranslation } from './usage-store'
import { claimWords, readNameParts, readWords, saveWords } from './words-store'
import { askWorkersAi, parseGateway } from './workers-ai-client'

const VERSIONS = { name: NAMES_VERSION, text: TRANSLATION_VERSION } as const

/** Names are nobody's own, so an allowance of theirs pays for them (F50-AC311). */
const PAYER = 'names'

type Words = Readonly<Record<WordsKind, readonly string[]>>

/**
 * Names and texts of a page as its reader is to be shown them, as far as they are kept,
 * and only where a page can turn them back to its own words (F50-AC312).
 * The others are asked for once the page is answered, and are there for the next
 * (F50-AC307): a large name that changed on the page would move all that is under it.
 */
export async function readShownWords(
  env: Env,
  later: Later,
  words: Partial<Words>,
  target: Lang,
): Promise<KeptWords> {
  const limits = parseTranslationLimits(env.TRANSLATION_LIMITS)
  if (limits.kind === 'off' || !takesTranslatedCovers(env)) return NO_WORDS
  const { name = [], text = [] } = words
  const asked = askedWords({ name, text }, target, limits.caps)
  if (!asked.name.length && !asked.text.length) return NO_WORDS
  try {
    const { kept, missing } = await readWords(
      env.DB,
      asked,
      target,
      VERSIONS,
      seconds(),
    )
    if (missing.name.length || missing.text.length)
      later(() => translateWords(env, limits, missing, target, later))
    return kept
  } catch (error) {
    // The page is there without them.
    console.error('Names were not read', error)
    return NO_WORDS
  }
}

async function translateWords(
  env: Env,
  limits: TranslationLimitsOn,
  missing: Words,
  target: Lang,
  page: Later,
) {
  const done = await Promise.allSettled([
    inTurn(page, (left) => writeNames(env, limits, missing.name, target, left)),
    translateTexts(env, limits, missing.text, target),
  ])
  // They are asked for again, an hour later at the soonest.
  for (const one of done)
    if (one.status === 'rejected')
      console.error('Names were not written', one.reason)
}

const askOf = (env: Env) =>
  askWorkersAi(env.AI, parseGateway(env.TRANSLATION_AI_GATEWAY))

const seconds = () => Math.floor(Date.now() / 1000)

const reserverOf =
  (env: Env, limits: TranslationLimitsOn) => (sentences: readonly string[]) =>
    reserveTranslation(
      env.DB,
      reservationOf(limits, { ownerUserId: PAYER, sentences, now: seconds() }),
    )

/** How many are asked for at the same time. */
const NAMES_AT_ONCE = 5
/** How many a page has written after it: there is half a minute for all of its lists. */
const NAMES_A_PAGE = 20
/** How many of those are left, once the lists before have had their turn. */
const namesLeft = new WeakMap<Later, Promise<number>>()

/**
 * Has the names of one list written after those of the lists before it on the same page:
 * then a community that was on one of them is known, and no more are asked for at once
 * than of a single list.
 */
function inTurn(page: Later, write: (left: number) => Promise<number>) {
  const before = namesLeft.get(page) ?? Promise.resolve(NAMES_A_PAGE)
  const turn = before.then(write)
  const asked = turn.catch(() => 0)
  namesLeft.set(
    page,
    Promise.all([before, asked]).then(([left, some]) => left - some),
  )
  return turn
}

/** Has names written, so many at most, and answers how many were asked for. */
async function writeNames(
  env: Env,
  limits: TranslationLimitsOn,
  names: readonly string[],
  target: Lang,
  most: number,
): Promise<number> {
  if (!names.length || most === 0) return 0
  const asked = { kind: 'name', target, version: VERSIONS.name } as const
  const now = seconds()
  const found = await readNameParts(env.DB, names, asked)
  const plan = planNames(names, found, now, most)
  async function write(some: readonly string[], known: WrittenNames) {
    const all = new Map<string, string>()
    const words = some.length
      ? await claimWords(env.DB, { ...asked, words: some, now })
      : []
    for (let at = 0; at < words.length; at += NAMES_AT_ONCE) {
      const written = new Map<string, string>()
      await Promise.all(
        words.slice(at, at + NAMES_AT_ONCE).map(async (name) => {
          const text = await writeName(env, limits, withKnown(name, known))
          if (text !== null) written.set(name, text)
        }),
      )
      await saveWords(env.DB, asked, written)
      for (const [name, text] of written) all.set(name, text)
    }
    return all
  }
  const known = new Map([
    ...plan.known,
    ...(await write(plan.communities, plan.known)),
  ])
  // Another page may have taken one of these, or the model may have had nothing for it.
  const unwritten = [...plan.communities, ...plan.waited].filter(
    (community) => !known.has(community),
  )
  await write(withoutParts(plan.names, unwritten), known)
  return plan.communities.length + plan.names.length
}

/** One name, and null where it is not to be had: the others go on. */
async function writeName(env: Env, limits: TranslationLimitsOn, name: string) {
  if (!hasKanaOrKanji(name)) return name.normalize('NFKC')
  try {
    if (!(await reserverOf(env, limits)([name]))) return null
    return parseName(await askOf(env)(nameMessages(name)), name)
  } catch (error) {
    console.error('A name was not written', error)
    return null
  }
}

async function translateTexts(
  env: Env,
  limits: TranslationLimitsOn,
  texts: readonly string[],
  target: Lang,
) {
  if (!texts.length) return
  const version = VERSIONS.text
  const asked = { kind: 'text', target, version } as const
  const words = await claimWords(env.DB, {
    ...asked,
    words: texts,
    now: seconds(),
  })
  for (const text of words) {
    const save = (translated: string) =>
      saveWords(env.DB, asked, new Map([[text, translated]]))
    await translatePage(
      {
        find: async () => null,
        reserve: reserverOf(env, limits),
        ask: askOf(env),
        // One that is in the reader's language already stays as it is.
        save: (_, answer) =>
          save(
            answer.kind === 'translated' ? inLines(text, answer.texts) : text,
          ),
      },
      { sentences: sentencesOf(text), target, version },
    )
  }
}
