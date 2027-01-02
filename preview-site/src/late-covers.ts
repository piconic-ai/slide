/** Turns the slowness of covers on, for ten minutes, and off again. */
export const SLOW_COVERS = '/_slow'
export const SLOW_SECONDS = 10 * 60

/**
 * How long the answer to a request is held back, in milliseconds. Covers come at once
 * where they were seen before, and then nobody sees what stands there while one is on
 * its way. Each takes a time of its own, so that they come in no order.
 */
export const heldBack = (pathname: string, random: number) =>
  pathname.startsWith('/covers/') ? 1000 + random * 3000 : 0
