/** The most one request may carry (F50-AC19). Characters are counted as code points. */
export type ReceiveCaps = Readonly<{
  maxSentences: number
  maxSentenceChars: number
  maxTotalChars: number
}>

/**
 * Bound the JSON body before reading it. A non-BMP character escaped as
 * \uXXXX\uXXXX takes 12 bytes, plus two quotes and a comma per sentence.
 */
export function maxBodyBytes(caps: ReceiveCaps): number {
  return 64 + caps.maxSentences * 3 + caps.maxTotalChars * 12
}

function codePoints(text: string): number {
  return Array.from(text).length
}

export function charsOf(sentences: readonly string[]): number {
  return sentences.reduce((total, text) => total + codePoints(text), 0)
}

export function withinCaps(
  sentences: readonly string[],
  caps: ReceiveCaps,
): boolean {
  if (sentences.length > caps.maxSentences) return false
  let total = 0
  for (const text of sentences) {
    const length = codePoints(text)
    total += length
    if (length > caps.maxSentenceChars || total > caps.maxTotalChars)
      return false
  }
  return true
}
