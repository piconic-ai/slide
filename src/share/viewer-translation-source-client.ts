import type { Lang } from '../site/i18n'
import { normalizeSentences } from '../translations/sentences'
import { sha256Hex } from '../translations/sha256'
import { type KeptPages, openKept } from './kept-slides'
import type { ReceiveCaps } from '../translations/receive-caps'
import {
  retryVisit,
  STREAM_DEADLINE_MS,
  type Rank,
} from './viewer-translation-stream'
import { createPageStream } from './viewer-translation-stream-client'
import { textsOfResponse } from './viewer-translation'

/** What the service made of a page's sentences: a translation, or none. */
type Answer = readonly string[] | null

function initialCollection(signal: AbortSignal) {
  const waiting = new Set<(discard: boolean) => void>()
  const timer = setTimeout(() => finish(), STREAM_DEADLINE_MS)
  const cancel = () => finish(true)
  signal.addEventListener('abort', cancel, { once: true })
  let collecting = true
  function finish(discard = false) {
    collecting = false
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    for (const resume of waiting) resume(discard)
  }
  function defer(
    article: boolean,
    start: () => Promise<Answer>,
    subscriber?: AbortSignal,
  ) {
    if (!article || !collecting) return
    return new Promise<Answer>((resolve) => {
      const leave = () => resume(true)
      function resume(discard: boolean) {
        waiting.delete(resume)
        subscriber?.removeEventListener('abort', leave)
        resolve(discard ? null : start())
      }
      waiting.add(resume)
      subscriber?.addEventListener('abort', leave, { once: true })
    })
  }
  return { finish, defer }
}

// Leaving a frame must not cancel the title's own request.
function followLegacy(
  response: Promise<Answer | undefined>,
  signal?: AbortSignal,
  viewer?: AbortSignal,
) {
  return new Promise<Answer>((resolve) => {
    const leave = () => finish(null)
    function finish(answer: Answer) {
      signal?.removeEventListener('abort', leave)
      viewer?.removeEventListener('abort', leave)
      resolve(answer)
    }
    signal?.addEventListener('abort', leave)
    viewer?.addEventListener('abort', leave)
    void response.then((answer) => finish(answer ?? null))
  })
}

/**
 * Where the viewer gets translations from: the service's endpoint, with what
 * it already answered and what it is answering now, by the page's sentences.
 * A page asked for twice, or by two callers at once, is sent once
 * (F50-AC61, F50-AC62).
 */
export function createTranslationSource(
  endpoint: string,
  target: Lang,
  stream?: {
    version?: string
    caps: ReceiveCaps
    signal: AbortSignal
    waitForMain?: boolean
  },
  kept: KeptPages = {},
): Readonly<{
  mainCollected?: (discard?: boolean) => void
  /** What was answered for these sentences, or undefined when nothing was. */
  answered: (texts: readonly string[]) => Answer | undefined
  /** Takes in a translation that came with the page, which is not asked for again. */
  keep: (texts: readonly string[], answer: readonly string[]) => void
  /**
   * Returns the shared generation for these texts. Only a return advances it,
   * never another frame's first visit. After an advance, the first subscriber
   * retries a failed request, even if it is a different frame.
   */
  visit: (texts: readonly string[], returned: boolean) => number
  /** Advances all generations on reselection of automatic translation. */
  reselect: () => void
  /** Stream only. Reports JSON keys of original texts as they go pending. */
  onPending?: (notify: (key: string) => void) => () => void
  /** Returns an in-flight answer promise or undefined. Starts no work. */
  joinPending: (
    page: number | undefined,
    texts: readonly string[],
    rank?: Rank,
    signal?: AbortSignal,
  ) => Promise<Answer> | undefined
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
      /** Return false to withdraw only this queued subscription. */
      beforeSend?: () => boolean
      /** Article frames time legacy I/O separately from collection. */
      article?: { onLegacy: () => void }
      visit?: number
      signal?: AbortSignal
    },
  ) => Promise<Answer>
}> {
  const pages =
    stream && createPageStream(endpoint, target, stream.caps, stream.version)
  const initial =
    stream?.waitForMain && !stream.signal.aborted
      ? initialCollection(stream.signal)
      : undefined
  if (pages)
    stream?.signal.addEventListener('abort', pages.dispose, { once: true })
  const failed = new Map<string, number>()
  const visits = new Map<string, number>()
  let generation = 0
  let selection = 0
  const shared = (key: string) => visits.get(key) ?? selection
  const answers = new Map<string, Answer>()
  const misses = Object.keys(kept).length ? new Set<string>() : undefined

  /** What was answered before, or came with the page (F50-AC288). */
  function knownAnswer(
    key: string,
    texts: readonly string[],
  ): Answer | undefined {
    const known = answers.get(key)
    if (known !== undefined || !misses || misses.has(key)) return known
    const normalized = normalizeSentences(texts)
    if (normalized) {
      const answer = openKept(kept, sha256Hex(JSON.stringify(normalized)))
      if (answer === null || answer?.length === texts.length) {
        answers.set(key, answer)
        return answer
      }
    }
    misses.add(key)
    return undefined
  }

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

  function joinPending(
    page: number | undefined,
    texts: readonly string[],
    rank: Rank = 'visible',
    signal?: AbortSignal,
    onLegacy?: () => void,
  ): Promise<Answer> | undefined {
    if (signal?.aborted || stream?.signal.aborted) return undefined
    const key = JSON.stringify(texts)
    if (misses) {
      const answer = knownAnswer(key, texts)
      if (answer !== undefined) return Promise.resolve(answer)
    }
    const visit = shared(key)
    const legacy = asking.get(key)
    if (legacy) {
      onLegacy?.()
      legacy.visit = Math.max(legacy.visit, visit)
      return followLegacy(legacy.promise, signal, stream?.signal)
    }
    const joined = pages?.joinPending(key, page, rank, visit, signal)
    return joined?.then((answer) => answer ?? null)
  }

  return {
    mainCollected: initial?.finish,
    onPending: stream?.signal.aborted ? undefined : pages?.onPending,
    joinPending,
    visit(texts, returned) {
      const key = JSON.stringify(texts)
      if (returned) visits.set(key, ++generation)
      return shared(key)
    },
    reselect() {
      selection = ++generation
      visits.clear()
    },
    keep(texts, answer) {
      answers.set(JSON.stringify(texts), answer)
    },
    answered(texts) {
      const key = JSON.stringify(texts)
      const answer = knownAnswer(key, texts)
      return answer === undefined ? pages?.answered(key) : answer
    },
    page: function request(page, texts, rank, options): Promise<Answer> {
      const key = JSON.stringify(texts)
      const { signal, normalized, article } = options
      if (signal?.aborted || stream?.signal.aborted)
        return Promise.resolve(null)
      if (!pages) return get(texts, false, options.visit ?? 0)
      const visit = visitFor(key, rank, options.visit)
      if (knownAnswer(key, texts) === undefined) {
        const joined = joinPending(page, texts, rank, signal, article?.onLegacy)
        if (joined) return joined
        const waiting = initial?.defer(
          !!article,
          () => request(page, texts, rank, options),
          signal,
        )
        if (waiting) return waiting
        if ((failed.get(key) ?? -1) >= visit) return Promise.resolve(null)
        failed.delete(key)
        const result = pages.request(
          key,
          normalized,
          page,
          rank,
          visit,
          signal,
          options.beforeSend,
        )
        if (result) return resolveStream(result, texts, false, visit, options)
      }
      article?.onLegacy()
      return get(texts, false, visit).then((answer) =>
        signal?.aborted || stream?.signal.aborted ? null : answer,
      )
    },
    get: (texts, ahead = false) => get(texts, ahead),
  }

  function visitFor(key: string, rank: Rank, requested?: number) {
    const visit = retryVisit(shared(key), rank, requested)
    if (visit > shared(key)) {
      generation = Math.max(generation, visit)
      visits.set(key, visit)
    }
    return visit
  }

  async function resolveStream(
    result: Promise<Answer | undefined>,
    texts: readonly string[],
    ahead: boolean,
    visit: number,
    options?: { signal?: AbortSignal; article?: { onLegacy: () => void } },
  ): Promise<Answer> {
    const signal = options?.signal
    const answer = await result
    if (answer !== undefined) return answer
    if (signal?.aborted || stream?.signal.aborted) return null
    // Recheck the shared request because another subscriber may have switched first.
    options?.article?.onLegacy()
    const legacy = await get(texts, ahead, visit)
    return signal?.aborted || stream?.signal.aborted ? null : legacy
  }

  async function get(texts: readonly string[], ahead: boolean, visit?: number) {
    const key = JSON.stringify(texts)
    const known = knownAnswer(key, texts)
    if (known !== undefined) return known
    let request = asking.get(key)
    if (!request && visit === undefined && pages) {
      if (stream?.signal.aborted) return null
      const joined = !failed.has(key) && pages.request(key, texts)
      if (joined) return resolveStream(joined, texts, ahead, shared(key))
    }
    if (request) request.visit = Math.max(request.visit, visit ?? 0)
    else request = startLegacy(key, texts, ahead, visit ?? shared(key))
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
