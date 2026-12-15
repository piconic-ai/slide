import { readTitleEligibility } from '../translations/title-eligibility-store'

export function timelineEligibility(
  db: D1Database,
  ids: readonly string[] | undefined,
) {
  if (ids) return readTitleEligibility(db, ids)
}
