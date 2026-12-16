import type { Lang } from '../site/i18n'
import { readModelLine } from './model-line'
import { pageKeyOf, type PageKey } from './page-key'
import { translationMessages, type ChatMessage } from './prompt'
import { worthAsking } from './source-language'
import type { StoredTranslation } from './store'
import { EMPTY_LINES, lastLine, nextLines } from './stream-lines'

/** What translating a page needs from outside: the store and the model. */
export type TranslationPorts = Readonly<{
  find: (key: PageKey) => Promise<StoredTranslation | null>
  /** Counts one new translation of these sentences. False when a limit leaves no room. */
  reserve: (sentences: readonly string[]) => Promise<boolean>
  save: (key: PageKey, translation: StoredTranslation) => Promise<void>
  /** The model's answer as text. Rejects when the model cannot be reached. */
  ask: (messages: readonly ChatMessage[]) => Promise<string>
}>

export type PageTranslation =
  | Readonly<{ kind: 'translated'; texts: readonly string[] }>
  | Readonly<{ kind: 'untranslated'; reason: 'language' | 'failed' | 'limit' }>

export function pageResult(translation: StoredTranslation): PageTranslation {
  return translation.kind === 'translated'
    ? translation
    : { kind: 'untranslated', reason: 'language' }
}

export async function saveAnswer(
  ports: Pick<TranslationPorts, 'save'>,
  key: PageKey,
  answer: StoredTranslation,
): Promise<void> {
  try {
    await ports.save(key, answer)
  } catch {
    // The reader can still use the answer when saving fails.
  }
}

function firstAnswer(
  raw: string,
  count: number,
  target: Lang,
): StoredTranslation | null {
  const asked = new Map([[1, count]])
  const settled = new Set<number>()
  const { lines, state } = nextLines(EMPTY_LINES, raw)
  const tail = lastLine(state)
  for (const line of tail === null ? lines : [...lines, tail]) {
    const answer = readModelLine(line, asked, settled, target)
    if (answer.kind === 'translated')
      return { kind: 'translated', texts: answer.texts }
    if (answer.kind === 'untranslatable') return { kind: 'untranslatable' }
  }
  return null
}

export async function translatePage(
  ports: TranslationPorts,
  input: Readonly<{
    /** Normalized, none empty. */
    sentences: readonly string[]
    target: Lang
    version: string
  }>,
): Promise<PageTranslation> {
  const { sentences, target } = input
  if (!worthAsking(sentences, target))
    return { kind: 'untranslated', reason: 'language' }

  const key = await pageKeyOf(input)
  const stored = await ports.find(key)
  if (stored) return pageResult(stored)
  if (!(await ports.reserve(sentences)))
    return { kind: 'untranslated', reason: 'limit' }

  let raw: string
  try {
    raw = await ports.ask(translationMessages([{ page: 1, sentences }], target))
  } catch {
    return { kind: 'untranslated', reason: 'failed' }
  }
  const answer = firstAnswer(raw, sentences.length, target)
  if (!answer) return { kind: 'untranslated', reason: 'failed' }

  await saveAnswer(ports, key, answer)
  return pageResult(answer)
}
