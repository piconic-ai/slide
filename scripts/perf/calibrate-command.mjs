// Usage: node scripts/perf/calibrate-command.mjs <report.json>
// Compares a bench report with the production medians (PERF-AC11).
import { readFileSync } from 'node:fs'
import { calibrate } from './calibrate.mjs'
import { PRODUCTION } from './tables.mjs'

const report = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const { rows, ok } = calibrate(report, PRODUCTION)
console.table(rows)
console.log(ok ? '合格' : '不合格')
if (!ok) process.exitCode = 1
