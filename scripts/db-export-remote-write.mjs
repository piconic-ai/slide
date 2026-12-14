// Where the copy of production is written (see scripts/db-export-remote.mjs).
// The checks that can fail run before anything is asked of production or put
// on disk: a copy that holds a table with an address never reaches a file.
import { existsSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { leftOver } from './db-export-plan.mjs'

/** Throws when `output` cannot be written, so that is known before the export blocks production. */
export function checkOutput(output) {
  if (existsSync(output))
    throw new Error(`${output} exists already; it is never overwritten.`)
  const parent = dirname(output)
  if (!existsSync(parent) || !statSync(parent).isDirectory())
    throw new Error(`The folder ${parent} does not exist.`)
}

/**
 * Writes the copy for its owner only, as a new file. The text is checked
 * first: a copy with a table to leave out, or an empty one, is not written.
 * A file this call made and could not finish is removed.
 */
export function writeCopy(output, sql, leave) {
  const found = leftOver(sql, leave)
  if (found.length)
    throw new Error(
      `The copy held ${found.join(', ')}, which hold email addresses; nothing was written.`,
    )
  if (!sql.trim()) throw new Error('The export is empty; nothing was written.')
  try {
    writeFileSync(output, sql, { mode: 0o600, flag: 'wx' })
  } catch (error) {
    // `wx` fails with EEXIST before it creates anything: that file is not ours.
    if (error.code !== 'EEXIST') rmSync(output, { force: true })
    throw error
  }
}
