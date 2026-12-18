export const TABLES_VERSION = 'provisional-1'

// Provisional round-trip estimates (ms) from the initial benchmark plan.
// Replace the assumed delays and jitter with production measurements.
export const REGIONS = {
  JP: {
    primary: { ms: 30, jitterMs: 5 },
    replica: { ms: 8, jitterMs: 2 },
    r2: { ms: 20, jitterMs: 5 },
  },
  SG: {
    primary: { ms: 60, jitterMs: 10 },
    replica: { ms: 8, jitterMs: 2 },
    r2: { ms: 40, jitterMs: 8 },
  },
  US: {
    primary: { ms: 110, jitterMs: 15 },
    replica: { ms: 8, jitterMs: 2 },
    r2: { ms: 60, jitterMs: 10 },
  },
  EU: {
    primary: { ms: 140, jitterMs: 20 },
    replica: { ms: 8, jitterMs: 2 },
    r2: { ms: 60, jitterMs: 10 },
  },
}

// Provisional equal weights until production traffic gives the reader mix.
export const SCREENS = {
  share: { weight: 1 },
  profile: { weight: 1 },
  file: { weight: 1 },
  top: { weight: 1 },
}
