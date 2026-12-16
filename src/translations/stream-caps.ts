import type { ReceiveCaps } from './receive-caps'

export const STREAM_MAX_PAGES = 5
export const STREAM_CAPS: ReceiveCaps = {
  maxSentences: 200,
  maxSentenceChars: 2000,
  maxTotalChars: 10000,
}

/** One page of a request: its number in the slide and its normalized sentences. */
export type StreamPage = Readonly<{
  page: number
  sentences: readonly string[]
}>

export function streamCapsFor(
  caps: ReceiveCaps,
  pageCount: number,
): ReceiveCaps {
  if (pageCount === 1) return caps
  return {
    maxSentences: Math.min(caps.maxSentences, STREAM_CAPS.maxSentences),
    maxSentenceChars: Math.min(
      caps.maxSentenceChars,
      STREAM_CAPS.maxSentenceChars,
    ),
    maxTotalChars: Math.min(caps.maxTotalChars, STREAM_CAPS.maxTotalChars),
  }
}
