const MAX_CONSECUTIVE_FAILURES = 3

export function completeTranslation(
  answer: readonly string[] | null,
  expected: number,
): answer is readonly string[] {
  return answer?.length === expected && answer.every((text) => !!text.trim())
}

export function translationFailures(
  previous: number,
  answer: readonly string[] | null,
  expected: number,
): number {
  return completeTranslation(answer, expected) ? 0 : previous + 1
}

export function translationHalted(failures: number): boolean {
  return failures >= MAX_CONSECUTIVE_FAILURES
}
