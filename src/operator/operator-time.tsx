/**
 * How every operator page shows a moment: ISO 8601 in UTC, as the operator's
 * pages always have, so that the same moment reads the same on every page.
 */
export const isoOf = (seconds: number) => new Date(seconds * 1000).toISOString()
