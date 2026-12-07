/** How long one person waits between two reads of a source page (F47-AC56). */
export const CHECK_INTERVAL_SECONDS = 60

/**
 * Characters that may continue a code, so a longer code never matches it.
 * Other text, such as Japanese, may touch the code directly.
 */
const WORD = /[a-z0-9_-]/

const fold = (text: string) => text.normalize('NFKC').toLowerCase()

/**
 * Whether one of the source page's descriptions holds the claimant's
 * verification code as a word of its own. Width and letter case do not
 * matter, since authors retype codes; a code inside a longer word, or a
 * blank code, never matches.
 */
export function codeInDescriptions(
  descriptions: readonly string[],
  code: string,
): boolean {
  const wanted = fold(code.trim())
  if (!wanted) return false
  return descriptions.some((description) => {
    const text = fold(description)
    for (
      let at = text.indexOf(wanted);
      at !== -1;
      at = text.indexOf(wanted, at + 1)
    ) {
      const before = text[at - 1]
      const after = text[at + wanted.length]
      if (
        (before === undefined || !WORD.test(before)) &&
        (after === undefined || !WORD.test(after))
      )
        return true
    }
    return false
  })
}

/**
 * When the person may read a source page again: a minute after their last
 * read, or now when that minute is over or they never read one.
 */
export function nextCheckAt(lastCheckedAt: number | null, now: number) {
  return lastCheckedAt === null
    ? now
    : Math.max(now, lastCheckedAt + CHECK_INTERVAL_SECONDS)
}
