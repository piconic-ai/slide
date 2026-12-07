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

/** Where the claimant's dispute of a registration stands. */
export type ClaimState =
  /** No code issued yet: the page shows the steps (F47-AC51). */
  | { kind: 'open' }
  /** A code to place and check (F47-AC57). */
  | { kind: 'issued'; code: string; issuedAt: number }
  /** The claimant asked the operator to check the code (F47-AC55). */
  | { kind: 'requested'; code: string; issuedAt: number }
  /** The operator rejected the dispute (F47-AC26). */
  | { kind: 'rejected' }

/**
 * The state a stored dispute row stands for. A row whose code fields are
 * missing is no dispute yet; an accepted one counts as open, since its
 * registration is gone and the page is not reached.
 */
export function claimStateOf(row: {
  code: string | null
  status: 'pending' | 'accepted' | 'rejected' | null
  issuedAt: number | null
  requestedAt: number | null
}): ClaimState {
  if (row.code === null || row.issuedAt === null) return { kind: 'open' }
  switch (row.status) {
    case 'rejected':
      return { kind: 'rejected' }
    case 'pending':
      return row.requestedAt === null
        ? { kind: 'issued', code: row.code, issuedAt: row.issuedAt }
        : { kind: 'requested', code: row.code, issuedAt: row.issuedAt }
    case 'accepted':
    case null:
      return { kind: 'open' }
  }
}
