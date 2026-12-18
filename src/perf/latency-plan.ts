import { onlyReads } from '../db/read-start'

export type Leg = Readonly<{ ms: number; jitterMs: number }>
export type RegionDelays = Readonly<{ primary: Leg; replica: Leg; r2: Leg }>
export type Place = 'primary' | 'replica'

/** The delay of one round trip, in whole milliseconds. */
export function delayMs(leg: Leg, seed: string, index: number): number {
  const { ms, jitterMs } = leg
  if (
    !Number.isFinite(ms) ||
    ms < 0 ||
    !Number.isFinite(jitterMs) ||
    jitterMs < 0
  )
    throw new RangeError('ms and jitterMs must be finite and non-negative')

  // FNV-1a over the UTF-8 bytes gives each round trip a repeatable draw.
  let hash = 0x811c9dc5
  for (const byte of new TextEncoder().encode(`${seed}:${index}`)) {
    hash = Math.imul(hash ^ byte, 0x01000193)
  }
  const u = (hash >>> 0) / 2 ** 32
  return Math.max(0, Math.round(ms + jitterMs * (2 * u - 1)))
}

/** Which D1 delay to use for a single statement or a whole batch. */
export function placeOfD1(
  constraint: string | null,
  sqls: readonly string[],
): Place {
  if (
    constraint === 'first-unconstrained' &&
    sqls.length > 0 &&
    sqls.every(onlyReads)
  )
    return 'replica'
  return 'primary'
}
