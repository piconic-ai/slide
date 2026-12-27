/**
 * How a slide comes forward when its cover is there (F03-AC260), as the owner set
 * it on 2026-12-27: "pop, stretch, snap". Sizes are parts of the whole slide.
 *
 * - pop: at once to a third, slowing down;
 * - stretch: on a little, slowly and evenly;
 * - snap: faster and faster, and still the moment it is whole.
 */
const START = 0.11
const POP = { size: 0.34, ms: 110 }
const STRETCH = { size: 0.442, ms: 260 }
const SNAP_MS = 110

export const LANDING_MS = POP.ms + STRETCH.ms + SNAP_MS

/** From one size to another, leaving and arriving at a given speed (per ms). */
function between(
  part: number,
  ms: number,
  [from, to]: readonly [number, number],
  [leaving, arriving]: readonly [number, number],
) {
  const square = part * part
  const cube = square * part
  return (
    (2 * cube - 3 * square + 1) * from +
    (cube - 2 * square + part) * ms * leaving +
    (3 * square - 2 * cube) * to +
    (cube - square) * ms * arriving
  )
}

/** The size of the slide so many milliseconds after its cover was there. */
export function landingSize(at: number) {
  const slow = (STRETCH.size - POP.size) / STRETCH.ms
  if (at <= POP.ms)
    return between(
      at / POP.ms,
      POP.ms,
      [START, POP.size],
      [(3 * (POP.size - START)) / POP.ms, slow],
    )
  const stretching = at - POP.ms
  if (stretching <= STRETCH.ms) return POP.size + stretching * slow
  const snapping = Math.min(1, (stretching - STRETCH.ms) / SNAP_MS)
  return between(
    snapping,
    SNAP_MS,
    [STRETCH.size, 1],
    [slow, (2.6 * (1 - STRETCH.size)) / SNAP_MS],
  )
}

const STEPS = 48

/** How far it is on its way from the first size to the whole, in even steps. */
export const LANDING = Array.from({ length: STEPS + 1 }, (_, step) => {
  const size = landingSize((step / STEPS) * LANDING_MS)
  return Number(((size - START) / (1 - START)).toFixed(4))
})
