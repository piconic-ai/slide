import { readFileSync } from 'node:fs'
import { ciScope } from './ci-scope.mjs'

// Reads changed paths from stdin, one a line, and prints job outputs.
const paths = readFileSync(0, 'utf8').split('\n').filter(Boolean)
for (const [name, value] of Object.entries(ciScope(paths)))
  console.log(`${name}=${value}`)
