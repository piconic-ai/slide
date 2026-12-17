import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import type { Rank } from './viewer-translation-stream'
import { createPageStream } from './viewer-translation-stream-client'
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
  stream?: { caps: ReceiveCaps; signal: AbortSignal },
): Readonly<{
  /** What was answered for these sentences, or undefined when nothing was. */
  answered: (texts: readonly string[]) => Answer | undefined
  /**
   * The translation of these sentences. Null when the service made none, or
   * could not be reached. A page sent ahead does not remember that the service
   * made none: the limits it met may be gone by the time the page is read.
   */
  get: (texts: readonly string[], ahead?: boolean) => Promise<Answer>
  page: (
    page: number,
    texts: readonly string[],
    rank: Rank,
    options: {
      /** The matching nonempty sentences from classifySentences. */
      normalized: readonly string[]
      visit?: number
      signal?: AbortSignal
    },
  ) => Promise<Answer>
}> {
  const pages = stream && createPageStream(endpoint, target, stream.caps)
  if (pages)
    stream?.signal.addEventListener('abort', pages.dispose, { once: true })
  const failed = new Map<string, number>()
  const answers = new Map<string, Answer>()
  const asking = new Map<
    string,
    { promise: Promise<Answer | undefined>; visit: number }
  >()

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
    answered(texts) {
      const key = JSON.stringify(texts)
      return answers.has(key) ? answers.get(key) : pages?.answered(key)
    },
    page(page, texts, rank, options) {
      const key = JSON.stringify(texts)
      const { visit = 0, signal, normalized } = options
      if (signal?.aborted || stream?.signal.aborted)
        return Promise.resolve(null)
      if (pages && !answers.has(key) && !asking.has(key)) {
        if ((failed.get(key) ?? -1) >= visit) return Promise.resolve(null)
        failed.delete(key)
        const result = pages.request(key, normalized, page, rank, visit, signal)
        if (result) return resolveStream(result, texts, false, visit, signal)
      }
      const legacy = get(texts, false, visit)
      if (!stream) return legacy
      return legacy.then((answer) =>
        signal?.aborted || stream.signal.aborted ? null : answer,
      )
    },
    get: (texts, ahead = false) => get(texts, ahead),
  }

  async function resolveStream(
    result: Promise<Answer | undefined>,
    texts: readonly string[],
    ahead: boolean,
    visit: number,
    signal?: AbortSignal,
  ): Promise<Answer> {
    const answer = await result
    if (answer !== undefined) return answer
    if (signal?.aborted || stream?.signal.aborted) return null
    // Recheck the shared request because another subscriber may have switched first.
    const legacy = await get(texts, ahead, visit)
    return signal?.aborted || stream?.signal.aborted ? null : legacy
  }

  async function get(texts: readonly string[], ahead: boolean, visit?: number) {
    const key = JSON.stringify(texts)
    const known = answers.get(key)
    if (known !== undefined) return known
    let request = asking.get(key)
    if (!request && visit === undefined && pages) {
      if (stream?.signal.aborted) return null
      const joined = !failed.has(key) && pages.request(key, texts)
      if (joined) return resolveStream(joined, texts, ahead, 0)
    }
    if (request) request.visit = Math.max(request.visit, visit ?? 0)
    else request = startLegacy(key, texts, ahead, visit ?? 0)
    return (await request.promise) ?? null
  }

  function startLegacy(
    key: string,
    texts: readonly string[],
    ahead: boolean,
    visit: number,
  ) {
    const request = { promise: send(texts, ahead), visit }
    asking.set(key, request)
    void request.promise.then((answer) => {
      asking.delete(key)
      // A failed title must not immediately send the same page over SSE.
      if (pages && answer === undefined) failed.set(key, request.visit)
      else failed.delete(key)
      if (answer !== undefined && (answer !== null || !ahead))
        answers.set(key, answer)
    })
    return request
  }
}
