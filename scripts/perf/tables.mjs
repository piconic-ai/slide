// The tables of the latency bench (docs/dev/read-latency-bench.md).
// 仮-1, 仮-2: the owner accepted this method on 2026-12-18. The values are
// reviewed at every release.

export const TABLES_VERSION = 'calibrated-1 (2026-12-18)'

// One D1 or R2 round trip from a reader's region, in ms, with its jitter.
//
// How the values were found (仮-2). The first response of `/@…` is a mix of
// the share URL (3 serial D1 trips) and the profile (5 serial D1 trips), 4 on
// average, on top of a local base of about 44 ms (the bench with every delay
// at 0: share 33 ms, profile 55 ms). With the median of production
// `wallTimeMs` of `/@…` by region from `cf o11y telemetry query`:
//   trip = (production median - 44) / 4
// Before read replication (2026-12-10 08:34 to 2026-12-17 08:34 UTC; every
// read went to the primary): JP 307, SG 718, US 819, EU 2,020 ms.
// After (2026-12-17 08:40 UTC to 2026-12-18 02:20 UTC; reads go to a copy):
// JP 398, SG 549, US 216, EU 216 ms. JP and SG have few samples (22 and 27).
// The R2 trip is set equal to the primary trip (the same distance to the
// primary's region); it is an assumption that no production number checks.
// Jitter is 10% of the trip. Re-read the numbers after every release.
export const REGIONS = {
  JP: {
    primary: { ms: 66, jitterMs: 7 },
    replica: { ms: 89, jitterMs: 9 },
    r2: { ms: 66, jitterMs: 7 },
  },
  SG: {
    primary: { ms: 169, jitterMs: 17 },
    replica: { ms: 126, jitterMs: 13 },
    r2: { ms: 169, jitterMs: 17 },
  },
  US: {
    primary: { ms: 194, jitterMs: 19 },
    replica: { ms: 43, jitterMs: 4 },
    r2: { ms: 194, jitterMs: 19 },
  },
  EU: {
    primary: { ms: 494, jitterMs: 49 },
    replica: { ms: 43, jitterMs: 4 },
    r2: { ms: 494, jitterMs: 49 },
  },
}

// The weight of a screen is its share of production requests (仮-1), from the
// sampled counts of 2026-12-17 08:40 UTC to 2026-12-18 02:20 UTC: `/@…` 452
// (split evenly between the share URL and the profile, as the log does not
// tell them apart), version files 2,182, the top 251.
export const SCREENS = {
  share: { weight: 226 },
  profile: { weight: 226 },
  file: { weight: 2182 },
  top: { weight: 251 },
}

// The production medians of `wallTimeMs` of `/@…` by region, the numbers the
// delays above were found from (see the comment on REGIONS for the windows).
// The calibration (PERF-AC11) compares the bench with these. `before` is the
// bench with every read on the primary, `after` the bench with reads on a
// copy. The tolerance is the initial value of the owner's procedure.
export const PRODUCTION = {
  before: { JP: 307, SG: 718, US: 819, EU: 2020 },
  after: { JP: 398, SG: 549, US: 216, EU: 216 },
  tolerance: 0.3,
}

// The run-to-run spread of the bench (2026-12-18, replica reads, warm cache,
// 12 readers, the same seed, two runs): up to 7.1% of a median, mostly under
// 4%. A change is not counted as better or worse inside this noise (初期値).
export const NOISE = 0.1
