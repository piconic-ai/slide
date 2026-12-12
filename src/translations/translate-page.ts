import type { Lang } from '../site/i18n'
import { parseTranslationAnswer } from './answer'
import { pageKeyOf, type PageKey } from './page-key'
import { translationMessages, type ChatMessage } from './prompt'
import { worthAsking } from './source-language'
import type { StoredTranslation } from './store'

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

function pageResult(translation: StoredTranslation): PageTranslation {
  return translation.kind === 'translated'
    ? translation
    : { kind: 'untranslated', reason: 'language' }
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
    raw = await ports.ask(translationMessages(sentences, target))
  } catch {
    return { kind: 'untranslated', reason: 'failed' }
  }
  const answer = parseTranslationAnswer(raw, {
    count: sentences.length,
    target,
  })
  if (answer.kind === 'failed')
    return { kind: 'untranslated', reason: 'failed' }

  try {
    await ports.save(key, answer)
  } catch {
    // The reader can still use the answer when saving fails.
  }
  return pageResult(answer)
}
