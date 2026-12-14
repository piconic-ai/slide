import type { Lang } from '../site/i18n'
import { textsOfResponse } from './viewer-translation'

/** What the service made of a page's sentences: a translation, or none. */
type Answer = readonly string[] | null

/**
 * Where the viewer gets translations from: the service's endpoint, with what
 * it already answered and what it is answering now, by the page's sentences.
 * A page asked for twice, or by two callers at once, is sent once
 * (F50-AC61, F50-AC62).
 */
export function createTranslationSource(
  endpoint: string,
  target: Lang,
): Readonly<{
  /** What was answered for these sentences, or undefined when nothing was. */
  answered: (texts: readonly string[]) => Answer | undefined
  /**
   * The translation of these sentences. Null when the service made none, or
   * could not be reached. A page sent ahead does not remember that the service
   * made none: the limits it met may be gone by the time the page is read.
   */
  get: (texts: readonly string[], ahead?: boolean) => Promise<Answer>
}> {
  const answers = new Map<string, Answer>()
  const asking = new Map<string, Promise<Answer | undefined>>()

  const send = async (
    texts: readonly string[],
    ahead: boolean,
  ): Promise<Answer | undefined> => {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The page on screen is not kept waiting behind a page sent ahead.
        ...(ahead ? { priority: 'low' as const } : {}),
        body: JSON.stringify({ target, texts }),
      })
      if (!response.ok) return undefined
      return textsOfResponse(await response.json(), texts.length)
    } catch {
      return undefined
    }
  }

  return {
    answered: (texts) => answers.get(JSON.stringify(texts)),
    async get(texts, ahead = false) {
      const key = JSON.stringify(texts)
      const known = answers.get(key)
      if (known !== undefined) return known
      let request = asking.get(key)
      if (!request) {
        request = send(texts, ahead)
        asking.set(key, request)
        void request.then((answer) => {
          asking.delete(key)
          // A failure is asked again later. So is a page sent ahead that got none.
          if (answer !== undefined && (answer !== null || !ahead))
            answers.set(key, answer)
        })
      }
      return (await request) ?? null
    },
  }
}
