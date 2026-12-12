/** One sentence as it is keyed and sent: NFC, every run of white space one space, no white space at the ends. */
export function normalizeSentence(text: string): string {
  return text.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

/**
 * A page's sentences, normalized, in the order given. Null when the list is
 * empty or a sentence has nothing left: the caller's list and the answer's
 * list correspond item by item, so nothing is dropped.
 */
export function normalizeSentences(
  texts: readonly string[],
): readonly string[] | null {
  const sentences = texts.map(normalizeSentence)
  return sentences.length === 0 || sentences.includes('') ? null : sentences
}
