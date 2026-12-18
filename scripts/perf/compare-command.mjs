// Usage: node scripts/perf/compare-command.mjs <before.json> <after.json>
// Prints how each cell moved between two bench reports (PERF-AC8).
import { readFileSync } from 'node:fs'
import { compareReports, renderComparison } from './compare.mjs'
import { NOISE } from './tables.mjs'

const before = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const after = JSON.parse(readFileSync(process.argv[3], 'utf8'))
console.log(renderComparison(compareReports(before, after, NOISE)))
