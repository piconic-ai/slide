import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from './receive-caps'
import { withinCaps } from './receive-caps'
import { normalizeSentence } from './sentences'
import { hasKanaOrKanji, worthAsking } from './source-language'

/**
 * What is kept in another language besides slides: names, which are written so that they
 * can be said aloud, and what communities say of themselves, which is translated.
 */
export type WordsKind = 'name' | 'text'

/** Words as a reader is shown them, with those of the page itself where they are others. */
export type ShownWords = Readonly<{ text: string; original?: string }>

/** By the words themselves, how a reader is shown them. */
export type KeptWords = Readonly<Record<WordsKind, ReadonlyMap<string, string>>>

export const NO_WORDS: KeptWords = { name: new Map(), text: new Map() }

export function shownWords(
  words: string,
  kept: KeptWords = NO_WORDS,
  kind: WordsKind = 'name',
): ShownWords {
  const text = kept[kind].get(words)
  return text === undefined || text === words
    ? { text: words }
    : { text, original: words }
}

/** The lines of a text as they are sent: each is translated by itself, and an empty one not. */
const linesOf = (text: string) => text.split('\n').map(normalizeSentence)
export const sentencesOf = (text: string) => linesOf(text).filter(Boolean)

/** A text whose sentences are these now, line by line as it was. */
export function inLines(text: string, sentences: readonly string[]) {
  const left = [...sentences]
  return linesOf(text)
    .map((line) => line && normalizeSentence(left.shift() ?? ''))
    .join('\n')
}

/**
 * Which words are worth asking for. Names are written for readers of English alone: one
 * in Latin letters is read as it is on a Japanese page too (F50-AC306).
 */
export function askedWords(
  words: Readonly<Record<WordsKind, readonly string[]>>,
  target: Lang,
  caps: ReceiveCaps,
): Readonly<Record<WordsKind, readonly string[]>> {
  const worth = {
    name: (name: string) => target === 'en' && hasKanaOrKanji(name),
    text: (text: string) => {
      const sentences = sentencesOf(text)
      return withinCaps(sentences, caps) && worthAsking(sentences, target)
    },
  }
  return {
    name: [...new Set(words.name)].filter(worth.name),
    text: [...new Set(words.text)].filter(worth.text),
  }
}
