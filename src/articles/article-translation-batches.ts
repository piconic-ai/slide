import {
  charsOf,
  type ReceiveCaps,
  withinCaps,
} from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'

/** UTF-16 offsets into the decoded source node, with an exclusive end. */
type Piece = Readonly<{
  node: number
  start: number
  end: number
  text: string
}>

function splitAt(points: string[], from: number, limit: number): number {
  let end = from
  let high = Math.min(points.length, from + limit)
  let candidate = high
  while (end < high) {
    const text = points.slice(from, candidate).join('')
    if (charsOf([normalizeSentence(text)]) <= limit) end = candidate
    else high = candidate - 1
    candidate = Math.ceil((end + high) / 2)
  }
  if (end === points.length) return end
  for (let i = end; i > from; i--) {
    if (/[\s。、！？.!?,;:；：]/u.test(points[i - 1])) return i
  }
  return end
}

function splitNode(value: string, node: number, limit: number): Piece[] {
  const pieces: Piece[] = []
  const points = Array.from(value)
  let offset = 0
  for (let from = 0; from < points.length;) {
    const end = splitAt(points, from, limit)
    if (end === from) {
      // A single code point expands beyond the cap. Leave it in place.
      offset += points[from++].length
      continue
    }
    const part = points.slice(from, end).join('')
    const text = part.trim()
    const start = offset + part.length - part.trimStart().length
    if (text) pieces.push({ node, start, end: start + text.length, text })
    offset += part.length
    from = end
  }
  return pieces
}

export function articleTranslationBatches(
  texts: readonly string[],
  caps: ReceiveCaps,
): readonly (readonly Piece[])[] {
  const limits = {
    ...caps,
    maxSentences: Math.min(40, caps.maxSentences),
    maxTotalChars: Math.min(1000, caps.maxTotalChars),
  }
  const limit = Math.min(limits.maxSentenceChars, limits.maxTotalChars)
  if (limit < 1 || limits.maxSentences < 1) return []

  const batches: Piece[][] = []
  let batch: Piece[] = []
  for (const [node, value] of texts.entries()) {
    for (const piece of splitNode(value, node, limit)) {
      const next = [...batch, piece].map((part) => part.text)
      if (
        !withinCaps(next, limits) ||
        !withinCaps(next.map(normalizeSentence), limits)
      ) {
        batches.push(batch)
        batch = []
      }
      batch.push(piece)
    }
  }
  if (batch.length) batches.push(batch)
  return batches
}
